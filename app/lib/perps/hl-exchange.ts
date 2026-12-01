import { encode } from "@msgpack/msgpack";
import { getBytes, keccak256, Signature, Wallet, ZeroAddress } from "ethers";
import type { Market } from "./hyperliquid";

/**
 * Hyperliquid exchange client. Trading actions (orders, cancels, leverage) are "L1 actions": msgpack-encoded,
 * hashed with the nonce, and signed by the user's approved agent key as an EIP-712 "phantom agent". This mirrors
 * hyperliquid-python-sdk (signing.py). The agent can trade but never withdraw.
 */
export const EXCHANGE = process.env.HYPERLIQUID_EXCHANGE || "https://api.hyperliquid.xyz/exchange";
export const IS_MAINNET = !/testnet/i.test(EXCHANGE);
export const HL_CHAIN = IS_MAINNET ? "Mainnet" : "Testnet";
/** Market orders are IOC limits this far through the mid, like Hyperliquid's own market orders. */
const SLIPPAGE = 0.05;

let lastNonce = 0;
/** Hyperliquid wants a unique, recent millisecond nonce per signer. */
export function nextNonce() {
  lastNonce = Math.max(Date.now(), lastNonce + 1);
  return lastNonce;
}

/** Numbers as Hyperliquid's wire strings: at most 8 decimals, no trailing zeros. */
export function floatToWire(value: number) {
  const text = value.toFixed(8).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
}

/** A price Hyperliquid accepts: ≤ 5 significant figures and ≤ 6 − szDecimals decimals. */
export function roundPrice(price: number, szDecimals: number) {
  const significant = Number(price.toPrecision(5));
  const decimals = Math.max(0, 6 - szDecimals);
  return Number(significant.toFixed(decimals));
}

export function roundSize(size: number, szDecimals: number) {
  const factor = 10 ** szDecimals;
  return Math.floor(size * factor + 1e-9) / factor;
}

function actionHash(action: unknown, nonce: number) {
  const packed = encode(action);
  const tail = new Uint8Array(9);
  new DataView(tail.buffer).setBigUint64(0, BigInt(nonce)); // nonce, big-endian
  tail[8] = 0; // no vault address
  const data = new Uint8Array(packed.length + tail.length);
  data.set(packed, 0);
  data.set(tail, packed.length);
  return keccak256(data);
}

export async function signL1(agent: Wallet, action: unknown, nonce: number) {
  const signature = await agent.signTypedData(
    { name: "Exchange", version: "1", chainId: 1337, verifyingContract: ZeroAddress },
    { Agent: [{ name: "source", type: "string" }, { name: "connectionId", type: "bytes32" }] },
    { source: IS_MAINNET ? "a" : "b", connectionId: getBytes(actionHash(action, nonce)) },
  );
  const { r, s, v } = Signature.from(signature);
  return { r, s, v };
}

export type ExchangeResult = { status: "ok" | "err"; response: unknown };

export async function post(body: unknown): Promise<ExchangeResult> {
  const response = await fetch(EXCHANGE, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  try {
    return JSON.parse(text) as ExchangeResult;
  } catch {
    return { status: "err", response: text.slice(0, 200) || `Hyperliquid answered ${response.status}` };
  }
}

/** Sign an L1 action with the agent key and send it. */
export async function sendL1(agent: Wallet, action: Record<string, unknown>) {
  const nonce = nextNonce();
  const signature = await signL1(agent, action, nonce);
  return post({ action, nonce, signature, vaultAddress: null });
}

/** The typed data the user's own wallet signs once to approve a Ketra agent on their Hyperliquid account. */
export function approveAgentTypedData(input: { agentAddress: string; agentName: string; nonce: number; chainId: number }) {
  return {
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      "HyperliquidTransaction:ApproveAgent": [
        { name: "hyperliquidChain", type: "string" },
        { name: "agentAddress", type: "address" },
        { name: "agentName", type: "string" },
        { name: "nonce", type: "uint64" },
      ],
    },
    primaryType: "HyperliquidTransaction:ApproveAgent",
    domain: { name: "HyperliquidSignTransaction", version: "1", chainId: input.chainId, verifyingContract: ZeroAddress },
    message: { hyperliquidChain: HL_CHAIN, agentAddress: input.agentAddress, agentName: input.agentName, nonce: input.nonce },
  };
}

/** Submit the user-signed agent approval. */
export function submitApproveAgent(input: { agentAddress: string; agentName: string; nonce: number; chainId: number; signature: string }) {
  const { r, s, v } = Signature.from(input.signature);
  return post({
    action: {
      type: "approveAgent",
      signatureChainId: `0x${input.chainId.toString(16)}`,
      hyperliquidChain: HL_CHAIN,
      agentAddress: input.agentAddress,
      agentName: input.agentName,
      nonce: input.nonce,
    },
    nonce: input.nonce,
    signature: { r, s, v },
  });
}

type OrderType = { limit: { tif: "Gtc" | "Ioc" | "Alo" } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: "tp" | "sl" } };

function orderWire(market: Market, isBuy: boolean, price: number, size: number, reduceOnly: boolean, type: OrderType) {
  return {
    a: market.assetId,
    b: isBuy,
    p: floatToWire(roundPrice(price, market.szDecimals)),
    s: floatToWire(roundSize(size, market.szDecimals)),
    r: reduceOnly,
    t: type,
  };
}

/** The price a market order is sent at: the mark pushed SLIPPAGE through, as an IOC limit. */
export function marketPrice(market: Market, isBuy: boolean) {
  const reference = market.lastPrice || market.markPrice;
  return roundPrice(reference * (isBuy ? 1 + SLIPPAGE : 1 - SLIPPAGE), market.szDecimals);
}

/**
 * An order action. Market orders are IOC limits through the mid; limits rest (GTC). Take-profit and stop-loss ride
 * along as reduce-only trigger orders in a "normalTpsl" group, which Hyperliquid places once the entry fills.
 */
export function orderAction(input: {
  market: Market;
  isBuy: boolean;
  size: number;
  kind: "market" | "limit";
  price?: number;
  reduceOnly: boolean;
  tp?: number;
  sl?: number;
}) {
  const { market, isBuy, size } = input;
  const entry =
    input.kind === "market"
      ? orderWire(market, isBuy, marketPrice(market, isBuy), size, input.reduceOnly, { limit: { tif: "Ioc" } })
      : orderWire(market, isBuy, input.price!, size, input.reduceOnly, { limit: { tif: "Gtc" } });
  const orders = [entry];
  for (const [trigger, tpsl] of [
    [input.tp, "tp"],
    [input.sl, "sl"],
  ] as const) {
    if (trigger == null) continue;
    // The trigger closes the position, so it is the opposite side; its limit sits SLIPPAGE past the trigger.
    const limit = trigger * (isBuy ? 1 - SLIPPAGE : 1 + SLIPPAGE);
    orders.push(
      orderWire(market, !isBuy, limit, size, true, { trigger: { isMarket: true, triggerPx: floatToWire(roundPrice(trigger, market.szDecimals)), tpsl } }),
    );
  }
  return { type: "order", orders, grouping: orders.length > 1 ? "normalTpsl" : "na" };
}

export function cancelAction(market: Market, oid: number) {
  return { type: "cancel", cancels: [{ a: market.assetId, o: oid }] };
}

export function leverageAction(market: Market, leverage: number) {
  return { type: "updateLeverage", asset: market.assetId, isCross: false, leverage };
}

/** Pull a readable error out of a Hyperliquid response (top-level error, or the first per-order error). */
export function exchangeError(result: ExchangeResult): string | null {
  if (result.status !== "ok") return String(result.response ?? "Hyperliquid refused the request.").slice(0, 200);
  const statuses = (result.response as { data?: { statuses?: unknown[] } } | null)?.data?.statuses ?? [];
  for (const status of statuses) {
    if (status && typeof status === "object" && "error" in status) return String((status as { error: unknown }).error).slice(0, 200);
  }
  return null;
}

/** The order id Hyperliquid assigned (resting or filled), if any. */
export function orderId(result: ExchangeResult): number | null {
  const statuses = (result.response as { data?: { statuses?: Record<string, { oid?: number }>[] } } | null)?.data?.statuses ?? [];
  const first = statuses[0];
  return first?.resting?.oid ?? first?.filled?.oid ?? null;
}

export function filled(result: ExchangeResult) {
  const statuses = (result.response as { data?: { statuses?: Record<string, unknown>[] } } | null)?.data?.statuses ?? [];
  return Boolean(statuses[0] && "filled" in statuses[0]);
}
