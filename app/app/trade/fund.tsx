"use client";

import { useEffect, useState } from "react";
import type { AccountView } from "@/lib/perps/client";
import { walletProvider } from "@/lib/perps/connect";
import type { FundQuote } from "@/lib/perps/relay";
import { theme, usd } from "./format";

type Phase = "idle" | "signing" | "bridging" | "landing" | "done";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** HyperEVM, so a wallet that has never used it can add it in one prompt. */
const HYPER_EVM = {
  chainId: "0x3e7",
  chainName: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: ["https://rpc.hyperliquid.xyz/evm"],
  blockExplorerUrls: ["https://hyperevmscan.io"],
};

async function quoteFor(trader: string, usdc: number): Promise<FundQuote> {
  const response = await fetch("/api/perps/fund/quote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ trader, usdc }),
  });
  const body = (await response.json().catch(() => ({}))) as FundQuote & { error?: string };
  if (!response.ok || body.error) throw new Error(body.error || "Relay has no route for this right now.");
  return body;
}

/**
 * Fund with HYPE: the trader's own wallet pays HYPE on HyperEVM; Relay swaps it to USDC in their Hyperliquid account.
 * `need` prefills the USDC to land; `onFunded` runs once it arrives (e.g. to open the position).
 */
export function FundSheet({
  account,
  need,
  purpose,
  onClose,
  onFunded,
}: {
  account: AccountView;
  need?: number;
  purpose?: string;
  onClose: () => void;
  onFunded: () => void;
}) {
  const [usdc, setUsdc] = useState(need ? String(Math.max(5, Math.ceil(need * 100) / 100)) : "50");
  const [quote, setQuote] = useState<FundQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");

  const amount = Number(usdc) || 0;

  useEffect(() => {
    if (amount < 5 || phase !== "idle") return;
    let live = true;
    const timer = setTimeout(async () => {
      setQuoting(true);
      try {
        const next = await quoteFor(account.trader, amount);
        if (live) {
          setQuote(next);
          setError("");
        }
      } catch (failure) {
        if (live) {
          setQuote(null);
          setError(failure instanceof Error ? failure.message : "No route.");
        }
      } finally {
        if (live) setQuoting(false);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [account.trader, amount, phase]);

  async function run() {
    const provider = walletProvider();
    if (!provider || !account.owner) {
      setError("No browser wallet found.");
      return;
    }
    setError("");
    try {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      if (String(accounts?.[0] ?? "").toLowerCase() !== account.owner) {
        throw new Error(`Switch your wallet to ${account.owner.slice(0, 6)}…${account.owner.slice(-4)}.`);
      }
      // A fresh quote right before sending: Relay quotes are short-lived.
      const fresh = await quoteFor(account.trader, amount);
      setQuote(fresh);
      setPhase("signing");
      try {
        await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HYPER_EVM.chainId }] });
      } catch (failure) {
        if ((failure as { code?: number })?.code !== 4902) throw failure;
        await provider.request({ method: "wallet_addEthereumChain", params: [HYPER_EVM] });
      }
      const before = account.collateral;
      for (const tx of fresh.txs) {
        const hash = String(
          await provider.request({
            method: "eth_sendTransaction",
            params: [{ from: account.owner, to: tx.to, data: tx.data, value: `0x${BigInt(tx.value).toString(16)}` }],
          }),
        );
        // Each step (an approval, then the deposit) must land before the next one.
        for (let i = 0; i < 120; i++) {
          const receipt = (await provider.request({ method: "eth_getTransactionReceipt", params: [hash] })) as { status?: string } | null;
          if (receipt?.status === "0x1") break;
          if (receipt?.status === "0x0") throw new Error("The transaction failed on-chain.");
          await wait(1500);
        }
      }
      setPhase("bridging");
      if (fresh.requestId) {
        for (let i = 0; i < 150; i++) {
          const status = (await (await fetch(`/api/perps/fund/status?id=${fresh.requestId}`)).json()) as { status?: string };
          if (status.status === "success") break;
          if (status.status === "failure" || status.status === "refund") throw new Error("Relay could not complete the swap; it refunds the HYPE to your wallet.");
          await wait(2000);
        }
      }
      setPhase("landing");
      for (let i = 0; i < 40; i++) {
        const latest = (await (await fetch(`/api/perps/account?trader=${account.trader}`, { cache: "no-store" })).json()) as AccountView;
        if (latest.collateral >= before + amount * 0.95) break;
        await wait(1500);
      }
      setPhase("done");
      onFunded();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "The deposit did not go through.";
      setError(/rejected|denied|4001/i.test(message) ? "Declined in your wallet." : message);
      setPhase("idle");
    }
  }

  const busy = phase !== "idle" && phase !== "done";
  const steps: [Phase, string][] = [
    ["signing", "Send HYPE from your wallet"],
    ["bridging", "Relay swaps HYPE to USDC"],
    ["landing", "USDC lands on Hyperliquid"],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-label="Fund with HYPE"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[420px] rounded-t-3xl border p-5 sm:rounded-3xl"
        style={{ background: theme.panel, borderColor: theme.line, color: theme.text }}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[16px] font-semibold">Fund with HYPE</p>
            <p className="mt-0.5 text-[12px]" style={{ color: theme.muted }}>
              {purpose ?? "Pay HYPE on HyperEVM. It lands as USDC margin on Hyperliquid."}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40" style={{ background: theme.raised }}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <label className="mt-4 block rounded-xl px-3 py-2.5" style={{ background: theme.raised }}>
          <span className="text-[11px]" style={{ color: theme.muted }}>USDC to land on Hyperliquid</span>
          <input
            value={usdc}
            disabled={busy}
            onChange={(event) => setUsdc(event.target.value.replace(/[^0-9.]/g, ""))}
            inputMode="decimal"
            className="mt-0.5 w-full bg-transparent text-[22px] font-semibold tabular-nums outline-none"
            style={{ color: theme.text }}
          />
        </label>

        <div className="mt-3 space-y-1.5 text-[13px] tabular-nums">
          <div className="flex justify-between">
            <span style={{ color: theme.muted }}>You pay</span>
            <span>{quoting ? "Quoting…" : quote ? `${Number(quote.pay.amount).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${quote.pay.symbol}` : "—"}</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: theme.muted }}>Route</span>
            <span>
              HYPE on HyperEVM → Relay → Hyperliquid USDC
            </span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: theme.muted }}>Relay fees · time</span>
            <span>{quote ? `${usd(quote.feesUsd)} · ~${Math.max(1, quote.seconds ?? 1)}s` : "—"}</span>
          </div>
        </div>

        {busy || phase === "done" ? (
          <ol className="mt-4 space-y-2 text-[13px]">
            {steps.map(([value, label], index) => {
              const order = ["signing", "bridging", "landing", "done"];
              const state = order.indexOf(phase) > index ? "done" : phase === value ? "now" : "next";
              return (
                <li key={value} className="flex items-center gap-2" style={{ color: state === "next" ? theme.muted : theme.text }}>
                  <span className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: state === "done" ? theme.up : theme.raised, color: state === "done" ? theme.onSide : theme.text }}>
                    {state === "done" ? "✓" : index + 1}
                  </span>
                  {label}
                  {state === "now" ? <span style={{ color: theme.muted }}>…</span> : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        {error ? <p className="mt-3 text-[13px]" style={{ color: theme.down }}>{error}</p> : null}

        <button
          type="button"
          onClick={run}
          disabled={busy || !quote || amount < 5}
          className="mt-4 h-12 w-full rounded-xl text-[15px] font-semibold disabled:opacity-40"
          style={{ background: theme.accent, color: theme.accentText }}
        >
          {phase === "signing"
            ? "Confirm in your wallet"
            : phase === "bridging"
              ? "Swapping HYPE to USDC"
              : phase === "landing"
                ? "Waiting for Hyperliquid"
                : amount < 5
                  ? "Minimum $5"
                  : `Fund ${usd(amount)} with HYPE`}
        </button>
      </div>
    </div>
  );
}
