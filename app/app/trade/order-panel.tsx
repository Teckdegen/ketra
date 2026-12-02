"use client";

import { useState } from "react";
import { signAndSend, type AccountView, type Market } from "@/lib/perps/client";
import { decimalsOf, price, theme, usd } from "./format";
import { LeverageControl } from "./leverage";
import { connectWallet, enableTrading } from "@/lib/perps/connect";

export type Notice = { tone: "ok" | "error"; text: string; detail?: string };

function clean(value: string) {
  return value.replace(/,/g, ".").replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
}

export function OrderPanel({
  market,
  account,
  pickedPrice,
  initialSide = "buy",
  onDone,
  onNotice,
  onFund,
  onConnect,
  connectLabel = "Connect wallet",
}: {
  market: Market;
  account: AccountView | null;
  pickedPrice: number | null;
  initialSide?: "buy" | "sell";
  onDone: () => void;
  onNotice: (notice: Notice) => void;
  /** Open HYPE funding for `need` USDC; `then` runs once it lands (opens the position). */
  onFund?: (need: number, then: () => void) => void;
  /** Set while this browser has no key yet: connect the wallet and derive it. */
  onConnect?: () => Promise<void>;
  connectLabel?: string;
}) {
  const [kind, setKind] = useState<"market" | "limit">("market");
  const [side, setSide] = useState<"buy" | "sell">(initialSide);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"base" | "usd">("usd");
  const [limit, setLimit] = useState("");
  const [leverage, setLeverage] = useState(Math.max(market.minLeverage || 1, Math.min(10, market.maxLeverage)));
  const [reduceOnly, setReduceOnly] = useState(false);
  const [triggers, setTriggers] = useState(false);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const [busy, setBusy] = useState("");
  const places = decimalsOf(market.tickSize);

  // A price clicked in the order book switches to a limit order at that price (state adjusted during render).
  const [seenPick, setSeenPick] = useState(pickedPrice);
  if (pickedPrice !== seenPick) {
    setSeenPick(pickedPrice);
    if (pickedPrice != null) {
      setKind("limit");
      setLimit(String(pickedPrice));
    }
  }

  const reference = kind === "limit" && Number(limit) > 0 ? Number(limit) : market.markPrice;
  const typed = Number(amount) || 0;
  const baseSize = unit === "usd" ? typed / reference : typed;
  const notional = baseSize * reference;
  const margin = notional / leverage;
  const fee = notional * (kind === "market" ? market.takerFee : market.makerFee);
  const available = account?.collateral ?? 0;
  // margin + fee must fit in the balance: n / L + n·f ≤ A, so n ≤ A·L / (1 + f·L).
  const maxNotional = Math.max(0, (available * leverage) / (1 + market.takerFee * leverage));
  const tooSmall = baseSize > 0 && (baseSize < market.minSize || notional < market.minNotional);
  const short = !reduceOnly && margin + fee > available + 1e-9;

  function setPortion(fraction: number) {
    const value = maxNotional * fraction;
    setAmount(unit === "usd" ? value.toFixed(2) : (value / reference).toFixed(Math.min(8, decimalsOf(market.stepSize))));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (baseSize <= 0 || tooSmall || busy) return;
    if (short) {
      // Not enough USDC on Hyperliquid: fund the shortfall (plus a little headroom) with HYPE, then open.
      const need = (margin + fee - available) * 1.02;
      onFund?.(Math.max(5, need), () => void place());
      return;
    }
    await place();
  }

  /** Sign the order with ML-DSA-44 and send it. */
  async function place() {
    const step = market.stepSize || 1e-8;
    const sized = Math.floor(baseSize / step + 1e-9) * step;
    setBusy("Signing with ML-DSA-44");
    try {
      const result = await signAndSend<{ filled?: boolean }>({
        type: "order",
        market: market.name,
        side,
        kind,
        size: sized.toFixed(Math.min(10, decimalsOf(step))),
        price: kind === "limit" ? limit : undefined,
        leverage,
        reduceOnly,
        tp: triggers && tp ? tp : undefined,
        sl: triggers && sl ? sl : undefined,
      });
      onNotice({
        tone: "ok",
        text:
          kind === "market" || result.filled
            ? `${side === "buy" ? "Long" : "Short"} ${market.base} filled`
            : `Limit ${side === "buy" ? "buy" : "sell"} placed at ${limit}`,
        detail: `Signed with ML-DSA-44 · ${result.signatureBytes.toLocaleString()}-byte signature · ${result.signMs.toFixed(0)} ms`,
      });
      setAmount("");
      onDone();
    } catch (error) {
      onNotice({ tone: "error", text: error instanceof Error ? error.message : "The order was not placed." });
    } finally {
      setBusy("");
    }
  }

  const buy = side === "buy";
  const needsKey = Boolean(onConnect);
  const needsWallet = needsKey || Boolean(account && !account.owner);
  const needsAgent = Boolean(account && account.owner && !account.tradingEnabled);

  /**
   * First run: link the wallet (it is the Hyperliquid account), fund it with HYPE if it is empty
   * (Hyperliquid will not approve an agent for an account with no deposit), approve Ketra's trading agent, then
   * place the order that was typed, if any.
   */
  async function setUp() {
    if (busy) return;
    if (onConnect) {
      setBusy("Confirm in your wallet");
      try {
        await onConnect();
      } catch (error) {
        fail(error);
      } finally {
        setBusy("");
      }
      return;
    }
    if (!account) return;
    setBusy(needsWallet ? "Confirm in your wallet" : "Approve in your wallet");
    try {
      const owner = needsWallet ? (await connectWallet()).owner : account.owner!;
      const latest = (await (await fetch(`/api/perps/account?trader=${account.trader}`, { cache: "no-store" })).json()) as AccountView;
      if (!(latest.equity > 0) && onFund) {
        setBusy("");
        onDone(); // pick up the freshly linked wallet before the funding sheet uses it
        const need = baseSize > 0 ? (margin + fee) * 1.02 : 10;
        onFund(Math.max(5, need), () => void enable(owner, baseSize > 0));
        return;
      }
      await enable(owner, false);
    } catch (error) {
      fail(error);
    } finally {
      setBusy("");
    }
  }

  async function enable(owner: string, thenPlace: boolean) {
    setBusy("Approve in your wallet");
    try {
      await enableTrading(account!.trader, owner);
      onNotice({ tone: "ok", text: "Trading enabled on Hyperliquid", detail: "Every order is still signed with your ML-DSA-44 key first." });
      onDone();
      if (thenPlace) await place();
    } catch (error) {
      fail(error);
    } finally {
      setBusy("");
    }
  }

  function fail(error: unknown) {
    const message = error instanceof Error ? error.message : "Trading was not enabled.";
    onNotice({ tone: "error", text: /rejected|denied|4001/i.test(message) ? "The signature was declined in your wallet." : message });
  }

  const label = busy
    ? busy
    : needsKey
      ? connectLabel
      : !account
      ? "Loading account"
      : needsWallet
        ? "Connect wallet"
        : needsAgent
          ? account.equity > 0
            ? "Enable trading"
            : "Fund with HYPE & enable trading"
          : baseSize <= 0
            ? "Enter an amount"
            : tooSmall
              ? `Minimum $${market.minNotional} and ${market.minSize} ${market.base}`
              : short
                ? `Fund with HYPE & ${buy ? "long" : "short"}`
                : `Sign & ${buy ? "Long" : "Short"} ${market.base}`;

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
          {unit === "usd" ? `≈ ${baseSize > 0 ? baseSize.toFixed(Math.min(8, decimalsOf(market.stepSize))) : "0"} ${market.base}` : `≈ ${usd(notional)}`}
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

      {needsWallet || needsAgent ? (
        <button
          type="button"
          onClick={setUp}
          disabled={Boolean(busy)}
          className="h-12 w-full rounded-xl text-[15px] font-semibold transition-opacity disabled:opacity-40"
          style={{ background: theme.accent, color: theme.accentText }}
        >
          {label}
        </button>
      ) : (
        <button
          type="submit"
          disabled={Boolean(busy) || baseSize <= 0 || tooSmall || !account || (short && !onFund)}
          className="h-12 w-full rounded-xl text-[15px] font-semibold transition-opacity disabled:opacity-40"
          style={{ background: buy ? theme.up : theme.down, color: theme.onSide }}
        >
          {label}
        </button>
      )}

      <dl className={`space-y-1.5 text-[12px] tabular-nums ${needsWallet || needsAgent ? "hidden" : ""}`}>
        {[
          ["Order value", usd(notional)],
          ["Margin required", usd(margin)],
          [`Fee (${((kind === "market" ? market.takerFee : market.makerFee) * 100).toFixed(3)}%)`, usd(fee, 4)],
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
