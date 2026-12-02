"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountView } from "@/lib/perps/client";
import { WalletAvatar } from "../wallet-avatar";
import { theme, usd, type Mode } from "./format";

type View = "home" | "receive";

const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

function ago(time: number) {
  return new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function Copy({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className="rounded-md px-2 py-1 text-[11px] font-medium"
      style={{ background: theme.raised, color: theme.text }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
      className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-medium"
      style={{ borderColor: theme.line, background: theme.panel, color: theme.text }}
    >
      {done ? "Copied" : "Copy address"}
    </button>
  );
}

/** The connected-wallet button, and the wallet panel it opens: balance, send, receive and recent activity. */
export function Profile({
  trader,
  relayer,
  account,
  mode,
  onToggleMode,
  onDisconnect,
  onPortfolio,
  onActivity,
  onDeposit,
  onConnect,
  connectLabel,
}: {
  trader: string | null;
  relayer: string | null;
  account: AccountView | null;
  mode: Mode;
  onToggleMode: () => void;
  onDisconnect: () => void;
  onPortfolio: () => void;
  onActivity: () => void;
  /** Fund the Hyperliquid account with USDC. */
  onDeposit: () => void;
  /** Connect the wallet and derive the quantum key; shown while this browser has none. */
  onConnect: () => Promise<void>;
  connectLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [view, setView] = useState<View>("home");
  const box = useRef<HTMLDivElement>(null);
  const address = relayer ?? trader;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (!address) {
    return (
      <button
        type="button"
        disabled={connecting}
        onClick={() => {
          setConnecting(true);
          void onConnect().finally(() => setConnecting(false));
        }}
        className="rounded-lg px-3 py-1.5 text-[12px] font-medium disabled:opacity-60"
        style={{ background: theme.accent, color: theme.accentText }}
      >
        {connecting ? "Confirm in your wallet" : connectLabel}
      </button>
    );
  }

  const equity = account?.equity ?? 0;
  const unrealized = account?.unrealized ?? 0;
  const [whole, cents] = usd(equity).split(".");

  const activity = [
    ...(account?.transfers ?? []).map((item) => ({
      key: `t${item.id}${item.direction}`,
      time: item.time,
      title: item.direction === "in" ? "Received" : "Sent",
      body: `${usd(item.amount)} ${item.direction === "in" ? "from" : "to"} ${short(item.counterparty)}`,
      tone: item.direction === "in" ? "up" : "plain",
    })),
    ...(account?.fills ?? []).map((fill) => ({
      key: `f${fill.id}`,
      time: fill.time,
      title: fill.kind === "liquidation" ? "Liquidated" : fill.side === "buy" ? "Bought" : "Sold",
      body: `${fill.size} ${fill.market.replace("-USD", "")} at ${fill.price.toLocaleString("en-US")}`,
      tone: fill.kind === "liquidation" ? "down" : "plain",
    })),
  ]
    .sort((a, b) => b.time - a.time)
    .slice(0, 3);

  const iconButton = "flex h-9 w-9 items-center justify-center rounded-full";

  return (
    <div ref={box} className="relative min-w-0">
      <button
        type="button"
        onClick={() => {
          setOpen((current) => !current);
          setView("home");
        }}
        aria-expanded={open}
        className="flex min-w-0 items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-[12px] font-medium tabular-nums"
        style={{ borderColor: open ? theme.text : theme.line, background: theme.raised, color: theme.text }}
      >
        <WalletAvatar seed={address} className="h-7 w-7" />
        <span className="truncate">{short(address)}</span>
        <svg viewBox="0 0 24 24" className="hidden h-3.5 w-3.5 shrink-0 sm:block" fill="none" stroke="currentColor" strokeWidth="2.4" style={{ transform: open ? "rotate(180deg)" : undefined }}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Wallet"
          className="fixed inset-x-2 top-16 z-50 max-h-[calc(100vh-80px)] overflow-y-auto rounded-3xl border p-5 whitespace-normal shadow-2xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[360px]"
          style={{ background: theme.panel, borderColor: theme.line, color: theme.text }}
        >
          {view === "home" ? (
            <>
              <div className="flex items-start justify-between">
                <div className="relative">
                  <WalletAvatar seed={address} className="h-14 w-14" />
                  <span
                    className="absolute -right-1 -bottom-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                    style={{ background: theme.accent, color: theme.accentText }}
                    title="Your Drade identity is an ML-DSA-44 quantum key"
                  >
                    PQ
                  </span>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={onToggleMode}
                    aria-label={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                    title={mode === "dark" ? "Light mode" : "Dark mode"}
                    className={iconButton}
                    style={{ color: theme.muted }}
                  >
                    {mode === "dark" ? (
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <circle cx="12" cy="12" r="4" />
                        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
                      </svg>
                    )}
                  </button>
                  <button type="button" onClick={onDisconnect} aria-label="Disconnect" className={iconButton} style={{ color: theme.muted }}>
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <p className="text-[17px] font-medium tabular-nums">{short(address)}</p>
                <Copy value={address} />
              </div>

              <p className="mt-3 text-[2.4rem] leading-none font-medium tracking-[-0.03em] tabular-nums">
                {whole}
                <span style={{ color: theme.muted }}>.{cents ?? "00"}</span>
              </p>
              <p className="mt-2 flex items-center gap-1.5 text-[13px] tabular-nums" style={{ color: theme.muted }}>
                <span style={{ color: unrealized >= 0 ? theme.up : theme.down }}>{unrealized >= 0 ? "▲" : "▼"}</span>
                {usd(Math.abs(unrealized))} unrealized
                <span className="ml-1">· USDC on Hyperliquid</span>
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onDeposit();
                  }}
                  className="flex h-24 flex-col justify-between rounded-2xl p-4 text-left"
                  style={{ background: theme.raised }}
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <path d="M12 4v12M7 11l5 5 5-5M5 20h14" />
                  </svg>
                  <span className="text-[16px] font-semibold">Deposit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView("receive")}
                  className="flex h-24 flex-col justify-between rounded-2xl p-4 text-left"
                  style={{ background: theme.raised }}
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v9M8 12.5l4 4 4-4" />
                  </svg>
                  <span className="text-[16px] font-semibold">Receive</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPortfolio();
                }}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full border text-[14px] font-medium"
                style={{ borderColor: theme.line }}
              >
                View portfolio <span aria-hidden="true">→</span>
              </button>

              <p className="mt-6 text-[15px] font-medium">Recent activity</p>
              <div className="mt-3 space-y-4">
                {activity.length ? (
                  activity.map((item) => (
                    <div key={item.key} className="flex gap-3">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px]"
                        style={{ background: theme.raised, color: item.tone === "up" ? theme.up : item.tone === "down" ? theme.down : theme.text }}
                      >
                        {item.title === "Received" ? "↓" : item.title === "Sent" ? "↑" : item.title === "Liquidated" ? "!" : "⇄"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex justify-between text-[13px]" style={{ color: theme.muted }}>
                          {item.title}
                          <span>{ago(item.time)}</span>
                        </p>
                        <p className="truncate text-[14px]">{item.body}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-[13px]" style={{ color: theme.muted }}>
                    No activity yet.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onActivity();
                }}
                className="mt-5 flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-medium"
                style={{ borderColor: theme.line }}
              >
                View all activity <span aria-hidden="true">→</span>
              </button>
            </>
          ) : (
            <div>
              <Back onBack={() => setView("home")} title="Receive USDC" />
              {relayer ? (
                <>
                  <div className="mt-5 rounded-2xl border p-4" style={{ borderColor: theme.line, background: theme.raised }}>
                    <div className="flex items-center gap-3">
                      <WalletAvatar seed={relayer} className="h-11 w-11 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[12px]" style={{ color: theme.muted }}>Your Hyperliquid account</p>
                        <p className="font-mono text-[17px] font-semibold tracking-tight">{short(relayer)}</p>
                      </div>
                    </div>
                    <p className="mt-3 font-mono text-[12px] leading-5 break-all" style={{ color: theme.muted }}>{relayer}</p>
                    <CopyButton value={relayer} />
                  </div>

                  <ul className="mt-4 space-y-2.5 text-[13px] leading-5">
                    <li className="flex gap-2.5">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: theme.up }} />
                      <span>Other Hyperliquid users can send USDC straight to this address.</span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: theme.up }} />
                      <span>Holding USDC on HyperEVM? Deposit it below, with no fee.</span>
                    </li>
                  </ul>

                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onDeposit();
                    }}
                    className="mt-4 h-11 w-full rounded-xl text-[14px] font-semibold"
                    style={{ background: theme.accent, color: theme.accentText }}
                  >
                    Deposit USDC from HyperEVM
                  </button>
                </>
              ) : (
                <p className="mt-5 text-[13px]" style={{ color: theme.muted }}>Connect your wallet to see your Hyperliquid account.</p>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Back({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={onBack} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full" style={{ background: theme.raised }}>
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M15 6 9 12l6 6" />
        </svg>
      </button>
      <p className="text-[15px] font-semibold">{title}</p>
    </div>
  );
}
