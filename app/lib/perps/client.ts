"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountView, Candle, Market, PublicTrade, Timeframe } from "./types";

export type { AccountView, Candle, Market, PublicTrade, Timeframe };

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
