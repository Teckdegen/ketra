"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountView } from "@/lib/perps/client";
import { WalletAvatar } from "../wallet-avatar";
import { theme, usd, type Mode } from "./format";

const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;

/** The connect button, or the connected wallet and its demo account: balance, PnL, reset and disconnect. */
export function Profile({
  account,
  loading,
  mode,
  onToggleMode,
  onConnect,
  onDisconnect,
  onReset,
  onPortfolio,
  onActivity,
}: {
  account: AccountView | null;
  /** The wallet is connected and its Base USDC is being read. */
  loading: boolean;
  mode: Mode;
  onToggleMode: () => void;
  onConnect: () => Promise<void>;
  onDisconnect: () => void;
  onReset: () => Promise<void>;
  onPortfolio: () => void;
  onActivity: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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

  if (loading) {
    return (
      <span className="rounded-lg px-3 py-1.5 text-[12px] font-medium" style={{ background: theme.raised, color: theme.muted }}>
        Reading your USDC…
      </span>
    );
  }

  if (!account) {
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
        {connecting ? "Connecting…" : "Connect wallet"}
      </button>
    );
  }

  const change = account.equity - account.start;
  const item = "flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] font-medium";

  return (
    <div ref={box} className="relative flex items-center gap-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg border py-1 pr-2.5 pl-1"
        style={{ borderColor: theme.line, background: open ? theme.raised : "transparent" }}
      >
        <WalletAvatar seed={account.owner} className="h-6 w-6 shrink-0" />
        <span className="text-[12px] font-medium tabular-nums">{usd(account.equity)}</span>
        <span className="hidden font-mono text-[12px] sm:inline" style={{ color: theme.muted }}>{short(account.owner)}</span>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Your account"
          className="absolute top-11 right-0 z-50 w-[300px] rounded-2xl border p-3 shadow-2xl"
          style={{ background: theme.panel, borderColor: theme.line, color: theme.text }}
        >
          <div className="px-1 pt-1 pb-3">
            <p className="text-[12px]" style={{ color: theme.muted }}>Your account · {short(account.owner)}</p>
            <p className="mt-1 text-[26px] font-semibold tracking-tight tabular-nums">{usd(account.equity)}</p>
            <p className="text-[12px] tabular-nums" style={{ color: change > 0 ? theme.up : change < 0 ? theme.down : theme.muted }}>
              {change >= 0 ? "+" : "-"}
              {usd(Math.abs(change))} since start · {usd(account.collateral)} free
            </p>
          </div>
          <p className="mb-2 rounded-xl px-3 py-2 text-[11px] leading-4" style={{ background: theme.raised, color: theme.muted }}>
            Started at your {usd(account.start)} USDC on Base. Play money, saved in this browser only: your wallet is never asked to sign or send anything.
          </p>
          <button type="button" className={item} onClick={() => { setOpen(false); onPortfolio(); }}>
            Positions <span style={{ color: theme.muted }}>{account.positions.length}</span>
          </button>
          <button type="button" className={item} onClick={() => { setOpen(false); onActivity(); }}>
            Trade history <span style={{ color: theme.muted }}>{account.fills.length}</span>
          </button>
          <button type="button" className={item} onClick={onToggleMode}>
            Theme <span style={{ color: theme.muted }}>{mode === "dark" ? "Dark" : "Light"}</span>
          </button>
          <button
            type="button"
            className={item}
            onClick={() => {
              if (window.confirm("Reset this account? Positions, orders and history are cleared and the balance goes back to your wallet's current USDC on Base.")) {
                setOpen(false);
                void onReset();
              }
            }}
          >
            Reset to wallet USDC
          </button>
          <button type="button" className={item} style={{ color: theme.down }} onClick={() => { setOpen(false); onDisconnect(); }}>
            Disconnect
          </button>
        </div>
      ) : null}
    </div>
  );
}
