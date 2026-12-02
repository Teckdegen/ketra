"use client";

import { sha256 } from "@noble/hashes/sha2.js";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, hexToBytes } from "@/lib/seed";
import { addWallet, readWallets } from "@/lib/wallets";
import { keyDerivationMessage, linkMessage, messageBytes, traderId } from "./message";

export type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (value: unknown) => void) => void;
  removeListener?: (event: string, listener: (value: unknown) => void) => void;
};

const OWNER = "ketra-perps-owner";

/** The wallet Web3Modal connected, if any (set by lib/perps/wallet-modal.tsx). */
let connected: Eip1193 | null = null;

export function setWalletProvider(provider: Eip1193 | null) {
  connected = provider;
}

export function injectedProvider(): Eip1193 | null {
  const injected = (globalThis as { ethereum?: Eip1193 }).ethereum;
  return injected && typeof injected.request === "function" ? injected : null;
}

export function walletProvider(): Eip1193 | null {
  return connected ?? injectedProvider();
}

function utf8Hex(text: string) {
  return `0x${bytesToHex(new TextEncoder().encode(text))}`;
}

async function personalSign(provider: Eip1193, address: string, text: string) {
  const signature = String(await provider.request({ method: "personal_sign", params: [utf8Hex(text), address] }));
  const clean = signature.replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{128,130}$/.test(clean)) throw new Error("The wallet returned an unexpected signature.");
  return `0x${clean}`;
}

/**
 * The ML-DSA-44 seed is sha256 of the signature's r and s. EOA wallets sign deterministically (RFC 6979), so the same
 * wallet gets the same quantum key back on any device. Only r and s are hashed, because wallets differ on v.
 */
export function seedFromSignature(signature: string) {
  const rs = hexToBytes(signature.replace(/^0x/, "").slice(0, 128));
  return bytesToHex(sha256(rs));
}

export function ownerOf(trader: string) {
  try {
    return localStorage.getItem(`${OWNER}:${trader.toLowerCase()}`);
  } catch {
    return null;
  }
}

export type Step = "connect" | "derive" | "link" | "register";

/**
 * Connect the user's normal wallet, derive their quantum trading key from one signature, link the wallet as the
 * trader's relayer with a second signature, and register with the perps engine. No password and no backup phrase:
 * signing the same message again with the same wallet restores the key.
 */
export async function connectWallet(onStep: (step: Step) => void = () => {}) {
  const provider = walletProvider();
  if (!provider) throw new Error("No browser wallet found. Install MetaMask, Rabby or another EVM wallet.");

  onStep("connect");
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  const owner = String(accounts?.[0] ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(owner)) throw new Error("The wallet did not share an address.");

  onStep("derive");
  const seed = seedFromSignature(await personalSign(provider, owner, keyDerivationMessage(owner)));
  const keys = ml_dsa44.keygen(hexToBytes(seed));
  const publicKey = bytesToHex(keys.publicKey);
  const trader = traderId(publicKey);

  onStep("link");
  const nonce = Date.now();
  const ownerSignature = await personalSign(provider, owner, linkMessage(trader, owner, nonce));

  onStep("register");
  const envelope = { trader, nonce, expiry: Date.now() + 60_000, action: { type: "register" as const } };
  const signature = bytesToHex(ml_dsa44.sign(messageBytes(envelope), keys.secretKey));
  const response = await fetch("/api/perps/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ publicKey, envelope, signature, owner, ownerSignature }),
  });
  const body = (await response.json().catch(() => ({}))) as { trader?: string; error?: string };
  if (!response.ok || !body.trader) throw new Error(body.error || "Could not register the quantum key.");

  // Stored without a password: the key can always be derived again by signing with the same wallet.
  await addWallet(seed, trader);
  try {
    localStorage.setItem(`${OWNER}:${trader}`, owner);
  } catch {}
  readWallets();
  return { trader, owner };
}

/**
 * Enable trading on Hyperliquid: Ketra creates an agent key for this trader (an ML-DSA-signed request), then the
 * trader's own wallet signs Hyperliquid's ApproveAgent for it, which Ketra submits. Needs a USDC deposit on
 * Hyperliquid first. The agent can trade but never withdraw.
 */
export async function enableTrading(trader: string, owner: string) {
  const provider = walletProvider();
  if (!provider) throw new Error("No browser wallet found. Install MetaMask, Rabby or another EVM wallet.");
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  if (String(accounts?.[0] ?? "").toLowerCase() !== owner.toLowerCase()) {
    throw new Error(`Switch your wallet to ${owner.slice(0, 6)}…${owner.slice(-4)}, the account linked to this key.`);
  }
  const { signAndSend } = await import("./client");
  const agent = await signAndSend<{ agentAddress: string; agentName: string; nonce: number; hyperliquidChain: string }>({ type: "agent" });
  const chainId = Number.parseInt(String(await provider.request({ method: "eth_chainId" })), 16);
  // Same typed data as lib/perps/hl-exchange.ts approveAgentTypedData; the server re-checks the signer before sending.
  const typed = {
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
    domain: { name: "HyperliquidSignTransaction", version: "1", chainId, verifyingContract: "0x0000000000000000000000000000000000000000" },
    message: { hyperliquidChain: agent.hyperliquidChain, agentAddress: agent.agentAddress, agentName: agent.agentName, nonce: agent.nonce },
  };
  const signature = String(await provider.request({ method: "eth_signTypedData_v4", params: [owner, JSON.stringify(typed)] }));
  const response = await fetch("/api/perps/agent/approve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ trader, chainId, signature }),
  });
  const body = (await response.json().catch(() => ({}))) as { approved?: boolean; error?: string };
  if (!response.ok || !body.approved) throw new Error(body.error || "Hyperliquid did not accept the approval.");
}
