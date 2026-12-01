import { keccak_256 } from "@noble/hashes/sha3.js";

/**
 * What a trader signs with ML-DSA-44 for Ketra perps on Hyperliquid mainnet. Shared by the browser (signing) and the server
 * (verifying), so both build the exact same bytes.
 */
export const DOMAIN = "KETRA_PERPS_HYPERLIQUID_MAINNET_V1";
/** A signed request is only good for this long. */
export const MAX_EXPIRY_MS = 120_000;

export type Side = "buy" | "sell";

export type Action =
  | { type: "register" }
  | {
      type: "order";
      market: string;
      side: Side;
      kind: "market" | "limit";
      /** Base-asset size as a decimal string. */
      size: string;
      /** Limit price as a decimal string; omitted for market orders. */
      price?: string;
      leverage: number;
      reduceOnly: boolean;
      tp?: string;
      sl?: string;
    }
  /** Cancel a resting Hyperliquid order (orderId is Hyperliquid's oid). */
  | { type: "cancel"; orderId: string; market?: string }
  | { type: "close"; market: string }
  /** Ask for a trading agent; the trader's own wallet then approves it on Hyperliquid. */
  | { type: "agent" }
  | { type: "faucet" }
  | { type: "transfer"; to: string; amount: string };

export type Envelope = {
  trader: string;
  /** Strictly increasing per trader. The browser uses a millisecond clock. */
  nonce: number;
  /** Unix milliseconds. */
  expiry: number;
  action: Action;
};

/** JSON with sorted keys and no undefined fields, so the signed bytes never depend on key order. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
}

export function messageBytes(envelope: Envelope) {
  return new TextEncoder().encode(`${DOMAIN}\n${canonical(envelope)}`);
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function fromHex(value: string) {
  const clean = value.replace(/^0x/, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** A trader's id is the last 20 bytes of keccak256 of their ML-DSA-44 public key, written like an address. */
export function traderId(publicKeyHex: string) {
  return `0x${hex(keccak_256(fromHex(publicKeyHex))).slice(-40)}`;
}

/**
 * The message a trader's normal wallet signs to derive their ML-DSA-44 key. It must never change: the same wallet
 * signs the same text and gets the same key back on any device. That signature never leaves the browser.
 */
export function keyDerivationMessage(address: string) {
  return [
    "Ketra quantum key",
    "",
    "Sign to create your ML-DSA-44 trading key on this device.",
    "This signature stays in your browser. Only sign this on Ketra.",
    "",
    `Wallet: ${address.toLowerCase()}`,
    "Version: 1",
  ].join("\n");
}

/** What the normal wallet signs once to link itself to a quantum trader as that trader's relayer. */
export function linkMessage(trader: string, owner: string, nonce: number) {
  return [
    "Ketra perps on Hyperliquid",
    "",
    `Link quantum trader ${trader.toLowerCase()}`,
    `to wallet ${owner.toLowerCase()} as its relayer.`,
    `Nonce: ${nonce}`,
  ].join("\n");
}
