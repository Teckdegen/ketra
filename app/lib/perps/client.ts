"use client";

import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { useEffect, useRef, useState } from "react";
import { bytesToHex, hexToBytes } from "@/lib/seed";
import { readWallets } from "@/lib/wallets";
import type { Book, Candle, Market, PublicTrade, Timeframe } from "./hyperliquid";
import type { AccountView } from "./engine";
import { messageBytes, traderId, type Action, type Envelope } from "./message";

export type { Book, Candle, Market, PublicTrade, Timeframe, AccountView };

let lastNonce = 0;
const keyCache = new Map<string, ReturnType<typeof ml_dsa44.keygen>>();

function keysFor(seedHex: string) {
  let keys = keyCache.get(seedHex);
  if (!keys) {
    keys = ml_dsa44.keygen(hexToBytes(seedHex));
    keyCache.set(seedHex, keys);
  }
  return keys;
}

/** The active wallet's ML-DSA-44 keys, or null when this device has none. */
export function activeKeys() {
  const store = readWallets();
  const wallet = store.wallets.find((item) => item.id === store.activeId);
  if (!wallet || !/^[0-9a-f]{64}$/.test(wallet.seed)) return null;
  const keys = keysFor(wallet.seed);
  return { ...keys, trader: traderId(bytesToHex(keys.publicKey)) };
}

export function activeTrader() {
  const keys = activeKeys();
  if (keys) return keys.trader;
  const store = readWallets();
  const address = store.wallets.find((item) => item.id === store.activeId)?.address ?? "";
  return /^0x[0-9a-fA-F]{40}$/.test(address) ? address.toLowerCase() : null;
}

function envelopeFor(trader: string, action: Action): Envelope {
  lastNonce = Math.max(Date.now(), lastNonce + 1);
  return { trader, nonce: lastNonce, expiry: Date.now() + 60_000, action };
}

function sign(envelope: Envelope, secretKey: Uint8Array) {
  return bytesToHex(ml_dsa44.sign(messageBytes(envelope), secretKey));
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok || data.error) throw new Error(data.error || "The request failed.");
  return data;
}

/** Register a seed's ML-DSA-44 key with Ketra and return the trader id. Safe to call again. */
export async function registerSeed(seedHex: string) {
  const keys = keysFor(seedHex);
  const publicKey = bytesToHex(keys.publicKey);
  const envelope = envelopeFor(traderId(publicKey), { type: "register" });
  const result = await post<{ trader: string }>("/api/perps/register", { publicKey, envelope, signature: sign(envelope, keys.secretKey) });
  return result.trader;
}

export type Signed<T> = T & { signatureBytes: number; signMs: number };

/** Sign an action with the active wallet's ML-DSA-44 key and send it. Registers the key first if needed. */
export async function signAndSend<T = Record<string, unknown>>(action: Action): Promise<Signed<T>> {
  const keys = activeKeys();
  if (!keys) throw new Error("No key on this device. Connect your wallet again.");
  const started = performance.now();
  const envelope = envelopeFor(keys.trader, action);
  const signature = sign(envelope, keys.secretKey);
  const signMs = performance.now() - started;
  try {
    const result = await post<T>("/api/perps/action", { envelope, signature });
    return { ...result, signatureBytes: signature.length / 2, signMs };
  } catch (error) {
    if (error instanceof Error && /Register first/.test(error.message)) {
      const store = readWallets();
      const wallet = store.wallets.find((item) => item.id === store.activeId);
      if (wallet) await registerSeed(wallet.seed);
      return signAndSend<T>(action);
    }
    throw error;
  }
}

/** Poll a JSON endpoint. Keeps the last good value while a refresh is in flight or fails. */
export function usePoll<T>(url: string | null, every: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const current = useRef(url);
  useEffect(() => {
    current.current = url;
    if (!url) return;
    let live = true;
    const run = async () => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        const body = (await response.json()) as T & { error?: string };
        if (!live || current.current !== url) return;
        if (!response.ok || body.error) setError(body.error || "Could not load.");
        else {
          setData(body);
          setError("");
        }
      } catch {
        if (live) setError("Could not load.");
      }
    };
    void run();
    const timer = setInterval(run, every);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, every, tick]);
  return { data, error, refresh: () => setTick((value) => value + 1) };
}
