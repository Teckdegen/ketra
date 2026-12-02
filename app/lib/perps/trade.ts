"use client";

import { sha256 } from "@noble/hashes/sha2.js";
import { Wallet } from "ethers";
import { bytesToHex, hexToBytes } from "@/lib/seed";
import { readWallets } from "@/lib/wallets";
import {
  approveAgentTypedData,
  cancelAction,
  exchangeError,
  filled,
  leverageAction,
  orderAction,
  orderId,
  roundSize,
  sendL1,
  submitApproveAgent,
  type ExchangeResult,
} from "./hl-exchange";
import type { Market } from "./hyperliquid";
import { walletProvider } from "./connect";

/**
 * Trading on Hyperliquid straight from the browser. The trading (agent) key is derived from the same wallet seed as
 * the quantum key, so it never leaves this device and Ketra's server holds no keys. The user's wallet approves it once
 * on Hyperliquid; it can place and cancel orders but can never withdraw or transfer funds.
 */

export const AGENT_NAME = "ketra";
const AGENT_DOMAIN = "KETRA_HYPERLIQUID_AGENT_V1";

const cache = new Map<string, Wallet>();

/** The trading key for a wallet seed: sha256(domain || seed). Same seed, same key, on any device. */
export function agentFromSeed(seedHex: string) {
  let agent = cache.get(seedHex);
  if (!agent) {
    const domain = new TextEncoder().encode(AGENT_DOMAIN);
    const seed = hexToBytes(seedHex);
    const input = new Uint8Array(domain.length + seed.length);
    input.set(domain, 0);
    input.set(seed, domain.length);
    agent = new Wallet(`0x${bytesToHex(sha256(input))}`);
    cache.set(seedHex, agent);
  }
  return agent;
}

/** The active wallet's trading key, or null when this device has no key. */
export function activeAgent() {
  const store = readWallets();
  const wallet = store.wallets.find((item) => item.id === store.activeId);
  if (!wallet || !/^[0-9a-f]{64}$/.test(wallet.seed)) return null;
  return agentFromSeed(wallet.seed);
}

function requireAgent() {
  const agent = activeAgent();
  if (!agent) throw new Error("No key on this device. Connect your wallet again.");
  return agent;
}

function check(result: ExchangeResult, fallback: string) {
  const error = exchangeError(result);
  if (error) throw new Error(/does not exist/i.test(error) ? "Hyperliquid does not know this device's trading key yet. Enable trading again." : error);
  if (!result) throw new Error(fallback);
  return result;
}

/**
 * Enable trading: the user's own wallet signs Hyperliquid's ApproveAgent for this device's trading key, and the
 * browser submits it to Hyperliquid. Needs USDC on Hyperliquid first.
 */
export async function enableTrading(owner: string) {
  const provider = walletProvider();
  if (!provider) throw new Error("No browser wallet found. Install MetaMask, Rabby or another EVM wallet.");
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  if (String(accounts?.[0] ?? "").toLowerCase() !== owner.toLowerCase()) {
    throw new Error(`Switch your wallet to ${owner.slice(0, 6)}…${owner.slice(-4)}, the account linked to this key.`);
  }
  const agent = requireAgent();
  const chainId = Number.parseInt(String(await provider.request({ method: "eth_chainId" })), 16);
  const nonce = Date.now();
  const typed = approveAgentTypedData({ agentAddress: agent.address, agentName: AGENT_NAME, nonce, chainId });
  const signature = String(await provider.request({ method: "eth_signTypedData_v4", params: [owner, JSON.stringify(typed)] }));
  const result = await submitApproveAgent({ agentAddress: agent.address, agentName: AGENT_NAME, nonce, chainId, signature });
  const error = exchangeError(result);
  if (error) throw new Error(/deposit/i.test(error) ? "Deposit USDC to your Hyperliquid account first, then enable trading." : error);
  return agent.address;
}

export type OrderInput = {
  market: Market;
  side: "buy" | "sell";
  kind: "market" | "limit";
  size: number;
  price?: number;
  leverage: number;
  reduceOnly: boolean;
  tp?: number;
  sl?: number;
};

/** Check an order the way Hyperliquid will, set the leverage, and place it. */
export async function placeOrder(input: OrderInput) {
  const agent = requireAgent();
  const { market } = input;
  const leverage = Math.floor(input.leverage);
  if (!Number.isFinite(leverage) || leverage < market.minLeverage || leverage > market.maxLeverage) {
    throw new Error(`Leverage on ${market.name} is ${market.minLeverage}x to ${market.maxLeverage}x on Hyperliquid.`);
  }
  const size = roundSize(input.size, market.szDecimals);
  if (!(size > 0)) throw new Error(`Enter a size of at least ${10 ** -market.szDecimals} ${market.base}.`);
  const reference = input.kind === "limit" ? Number(input.price) : market.markPrice;
  if (!(reference > 0)) throw new Error("Enter a valid limit price.");
  if (size * reference < market.minNotional) throw new Error(`Hyperliquid's minimum order is $${market.minNotional}.`);
  const long = input.side === "buy";
  const { tp, sl } = input;
  if (tp != null && (!(tp > 0) || (long ? tp <= reference : tp >= reference))) throw new Error("Take profit must be above entry for a long and below for a short.");
  if (sl != null && (!(sl > 0) || (long ? sl >= reference : sl <= reference))) throw new Error("Stop loss must be below entry for a long and above for a short.");

  if (!input.reduceOnly) check(await sendL1(agent, leverageAction(market, leverage)), "Leverage was not set.");
  const result = check(
    await sendL1(agent, orderAction({ market, isBuy: long, size, kind: input.kind, price: input.kind === "limit" ? reference : undefined, reduceOnly: input.reduceOnly, tp, sl })),
    "The order was not placed.",
  );
  if (input.kind === "market" && !filled(result)) throw new Error("The market order did not fill within 5% of the price.");
  return { filled: filled(result), orderId: orderId(result) };
}

export async function cancelOrder(market: Market, oid: number) {
  check(await sendL1(requireAgent(), cancelAction(market, oid)), "The order was not cancelled.");
}

/** Close a position with a reduce-only market order for its full size. `size` is signed: negative for a short. */
export async function closePosition(market: Market, size: number) {
  if (!size) throw new Error("There is no open position in that market.");
  const result = check(
    await sendL1(requireAgent(), orderAction({ market, isBuy: size < 0, size: Math.abs(size), kind: "market", reduceOnly: true })),
    "The position was not closed.",
  );
  return { filled: filled(result) };
}
