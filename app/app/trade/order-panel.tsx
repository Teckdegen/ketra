"use client";

import { useState } from "react";
import type { AccountView, Market } from "@/lib/perps/client";
import { placeOrder } from "@/lib/perps/demo";
import { decimalsOf, price, theme, usd } from "./format";
import { LeverageControl } from "./leverage";

export type Notice = { tone: "ok" | "error"; text: string; detail?: string };

function clean(value: string) {
  return value.replace(/,/g, ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
}

export function OrderPanel({
  market,
  account,
  loading = false,
  loadError = "",
  onRetry,
  initialSide = "buy",
  onDone,
  onNotice,
  onConnect,
}: {
  market: Market;
  /** The connected wallet's demo account, or null before a wallet is connected. */
  account: AccountView | null;
  /** The wallet is connected and its Base USDC is being read to open the account. */
  loading?: boolean;
  /** Reading the wallet's Base USDC failed. */
  loadError?: string;
  onRetry?: () => void;
  initialSide?: "buy" | "sell";
  onDone: () => void;
  onNotice: (notice: Notice) => void;
  onConnect: () => Promise<void>;
}) {
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"base" | "usd">("usd");
  const [limit, setLimit] = useState("");
  const [leverage, setLeverage] = useState(Math.max(market.minLeverage || 1, market.maxLeverage));
  const [reduceOnly, setReduceOnly] = useState(false);
  const [triggers, setTriggers] = useState(false);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const places = decimalsOf(market.tickSize);

  const reference = kind === "limit" && Number(limit) > 0 ? Number(limit) : market.markPrice;
  const typed = Number(amount) || 0;
  const baseSize = unit === "usd" ? typed / reference : typed;
  const notional = baseSize * reference;
  const margin = notional / leverage;
  const fee = notional * market.takerFee;
  const available = account?.collateral ?? 0;
  // margin + fee must fit in the balance: n / L + n·f ≤ A, so n ≤ A·L / (1 + f·L).
  const maxNotional = Math.max(0, (available * leverage) / (1 + market.takerFee * leverage));
  const tooSmall = baseSize > 0 && notional < market.minNotional;
  const short = !reduceOnly && margin + fee > available + 1e-9;

  function setPortion(fraction: number) {
    const value = maxNotional * fraction;
    setAmount(unit === "usd" ? value.toFixed(2) : Math.floor(value / reference).toString());
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    if (loadError) {
      onRetry?.();
      return;
    }
    if (!account) {
      try {
        await onConnect();
      } catch (error) {
        onNotice({ tone: "error", text: error instanceof Error ? error.message : "Could not connect." });
      }
      return;
    }
    if (baseSize <= 0 || tooSmall || short) return;
    try {
      const result = placeOrder(account.owner, {
        market,
        side,
        kind,
        size: baseSize,
        price: kind === "limit" ? Number(limit) : undefined,
        leverage,
        reduceOnly,
        tp: triggers && tp ? Number(tp) : undefined,
        sl: triggers && sl ? Number(sl) : undefined,
      });
      onNotice({
        tone: "ok",
        text: result.filled ? `${side === "buy" ? "Long" : "Short"} ${market.base} opened` : `Limit ${side === "buy" ? "buy" : "sell"} placed at ${limit}`,
        detail: "Play money. Nothing left your wallet.",
      });
      setAmount("");
      onDone();
    } catch (error) {
      onNotice({ tone: "error", text: error instanceof Error ? error.message : "The order was not placed." });
    }
  }

  const buy = side === "buy";
  const label = loading
    ? "Reading your USDC on Base…"
    : loadError
      ? "Could not read your USDC. Retry"
      : !account
        ? "Connect wallet"
        : baseSize <= 0
          ? "Enter an amount"
          : tooSmall
            ? `Minimum $${market.minNotional}`
            : short
              ? available > 0
                ? "Not enough balance"
                : "No USDC on Base in this wallet"
              : `${buy ? "Long" : "Short"} ${market.base}`;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-3">
      <div className="flex border-b text-[13px] font-medium" style={{ borderColor: theme.line }}>
        {(["market", "limit"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setKind(value)}
            className="flex-1 border-b-2 py-2"
            style={{ borderColor: kind === value ? theme.accent : "transparent", color: kind === value ? theme.text : theme.muted }}
          >
            {value === "market" ? "Market" : "Limit"}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 rounded-lg p-1" style={{ background: theme.raised }}>
        {(["buy", "sell"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setSide(value)}
            className="rounded-md py-2 text-[13px] font-semibold"
            style={{
              background: side === value ? (value === "buy" ? theme.up : theme.down) : "transparent",
              color: side === value ? theme.onSide : theme.muted,
            }}
          >
            {value === "buy" ? "Buy / Long" : "Sell / Short"}
          </button>
        ))}
      </div>

      <LeverageControl market={market} value={leverage} onChange={setLeverage} side={side} reference={reference} places={places} />

      {kind === "limit" ? (
        <label className="block rounded-lg border px-3 py-2" style={{ borderColor: theme.line }}>
          <span className="text-[11px]" style={{ color: theme.muted }}>Limit price (USD)</span>
          <input
            value={limit}
            onChange={(event) => setLimit(clean(event.target.value))}
            inputMode="decimal"
            placeholder={price(market.markPrice, places).replace(/,/g, "")}
            className="mt-0.5 w-full bg-transparent text-[15px] tabular-nums outline-none"
            style={{ color: theme.text }}
          />
        </label>
      ) : null}

      <label className="block rounded-lg border px-3 py-2" style={{ borderColor: theme.line }}>
        <span className="flex items-center justify-between text-[11px]" style={{ color: theme.muted }}>
          Amount
          <button
            type="button"
            onClick={() => {
              setUnit(unit === "usd" ? "base" : "usd");
              setAmount("");
            }}
            className="rounded px-1.5 py-0.5 font-medium"
            style={{ background: theme.raised, color: theme.text }}
          >
            {unit === "usd" ? "USD" : market.base} ⇄
          </button>
        </span>
        <input
          value={amount}
          onChange={(event) => setAmount(clean(event.target.value))}
          inputMode="decimal"
          placeholder="0"
          className="mt-0.5 w-full bg-transparent text-[15px] tabular-nums outline-none"
          style={{ color: theme.text }}
        />
        <span className="text-[11px] tabular-nums" style={{ color: theme.muted }}>
          {unit === "usd" ? `≈ ${baseSize > 0 ? Math.round(baseSize).toLocaleString("en-US") : "0"} ${market.base}` : `≈ ${usd(notional)}`}
        </span>
      </label>

      <div className="grid grid-cols-4 gap-1.5">
        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <button
            key={fraction}
            type="button"
            onClick={() => setPortion(fraction)}
            className="rounded-md py-1 text-[11px] font-medium"
            style={{ background: theme.raised, color: theme.muted }}
          >
            {fraction * 100}%
          </button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-[12px]" style={{ color: theme.muted }}>
        <input type="checkbox" checked={reduceOnly} onChange={(event) => setReduceOnly(event.target.checked)} className="trade-check" />
        Reduce only
      </label>
      <label className="flex items-center gap-2 text-[12px]" style={{ color: theme.muted }}>
        <input type="checkbox" checked={triggers} onChange={(event) => setTriggers(event.target.checked)} className="trade-check" />
        Take profit / Stop loss
      </label>
      {triggers ? (
        <div className="grid grid-cols-2 gap-2">
          {[
            ["TP price", tp, setTp],
            ["SL price", sl, setSl],
          ].map(([name, value, set]) => (
            <input
              key={name as string}
              value={value as string}
              onChange={(event) => (set as (next: string) => void)(clean(event.target.value))}
              inputMode="decimal"
              placeholder={name as string}
              className="rounded-lg border bg-transparent px-3 py-2 text-[13px] tabular-nums outline-none"
              style={{ borderColor: theme.line, color: theme.text }}
            />
          ))}
        </div>
      ) : null}

      {!account ? (
        <button
          type="submit"
          className="h-12 w-full rounded-xl text-[15px] font-semibold"
          style={{ background: theme.accent, color: theme.accentText }}
        >
          {label}
        </button>
      ) : (
        <button
          type="submit"
          disabled={baseSize <= 0 || tooSmall || short}
          className="h-12 w-full rounded-xl text-[15px] font-semibold transition-opacity disabled:opacity-40"
          style={{ background: buy ? theme.up : theme.down, color: theme.onSide }}
        >
          {label}
        </button>
      )}

      <p className="rounded-lg px-3 py-2 text-[11px] leading-4" style={{ background: theme.raised, color: theme.muted }}>
        Your balance starts at this wallet&apos;s USDC on Base. Trades are play money at live Clanker prices: nothing is signed and your funds never move.
      </p>

      <dl className={`space-y-1.5 text-[12px] tabular-nums ${!account ? "hidden" : ""}`}>
        {[
          ["Balance", usd(available)],
          ["Order value", usd(notional)],
          ["Margin required", usd(margin)],
          [`Fee (${(market.takerFee * 100).toFixed(2)}%)`, usd(fee, 4)],
        ].map(([name, value]) => (
          <div key={name} className="flex justify-between">
            <dt style={{ color: theme.muted }}>{name}</dt>
            <dd style={{ color: theme.text }}>{value}</dd>
          </div>
        ))}
      </dl>
    </form>
  );
}
