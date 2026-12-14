"use client";

/**
 * Demo trading. Every connected wallet gets a play-money account that lives only in this browser (localStorage).
 * It starts at the wallet's USDC balance on Base, read once (read only): nothing is signed, nothing is sent, and the
 * wallet's own funds never move. Prices are real Clanker prices, so PnL, fees, take profit, stop loss and
 * liquidation all play out as they would for real.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { liquidationPrice, shouldLiquidate } from "./risk";
import type { AccountView, FillView, Market, OrderView, PositionView, Side } from "./types";

const KEY = "drade-demo";
const CHANGED = "drade-demo-changed";
const KEEP = 200;

type Position = { market: string; size: number; entry: number; margin: number; tp?: number; sl?: number };
/** `start` is the wallet's Base USDC when the account was opened (or last reset). */
type Book = { start: number; balance: number; positions: Position[]; orders: OrderView[]; history: OrderView[]; fills: FillView[] };

const fresh = (start: number): Book => ({ start, balance: start, positions: [], orders: [], history: [], fills: [] });
const keyFor = (owner: string) => `${KEY}:${owner.toLowerCase()}`;
let counter = 0;
const newId = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

function saved(owner: string): Book | null {
  try {
    const book = JSON.parse(localStorage.getItem(keyFor(owner)) ?? "null") as Book | null;
    if (book && typeof book.start === "number" && typeof book.balance === "number" && Array.isArray(book.positions)) return { ...fresh(book.start), ...book };
  } catch {}
  return null;
}

function read(owner: string): Book {
  const book = saved(owner);
  if (!book) throw new Error("Your account is still loading. Try again in a moment.");
  return book;
}

/** The wallet's USDC on Base, from the app's read-only route. */
export async function baseUsdc(owner: string) {
  const response = await fetch(`/api/perps/usdc?address=${owner}`, { cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as { usdc?: number; error?: string };
  if (!response.ok || typeof body.usdc !== "number") throw new Error(body.error || "Could not read your USDC on Base.");
  return body.usdc;
}

function write(owner: string, book: Book) {
  book.history = book.history.slice(0, KEEP);
  book.fills = book.fills.slice(0, KEEP);
  try {
    localStorage.setItem(keyFor(owner), JSON.stringify(book));
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

function fill(book: Book, market: Market, side: Side, size: number, price: number, leverage: number, kind: string, extra?: { tp?: number; sl?: number }) {
  const signed = side === "buy" ? size : -size;
  const fee = size * price * market.takerFee;
  const index = book.positions.findIndex((item) => item.market === market.name);
  const current = index >= 0 ? book.positions[index] : null;
  let pnl = 0;

  if (!current || Math.sign(current.size) === Math.sign(signed)) {
    // Open or add: lock margin at this leverage, average the entry.
    const margin = (size * price) / leverage;
    if (margin + fee > book.balance + 1e-9) throw new Error("Not enough balance for that size.");
    book.balance -= margin + fee;
    if (current) {
      const total = current.size + signed;
      current.entry = (current.entry * Math.abs(current.size) + price * size) / Math.abs(total);
      current.size = total;
      current.margin += margin;
      if (extra?.tp) current.tp = extra.tp;
      if (extra?.sl) current.sl = extra.sl;
    } else {
      book.positions.push({ market: market.name, size: signed, entry: price, margin, tp: extra?.tp, sl: extra?.sl });
    }
  } else {
    // Reduce, close, or flip: release margin pro rata and settle PnL on the closed part.
    const closing = Math.min(size, Math.abs(current.size));
    const share = closing / Math.abs(current.size);
    const released = current.margin * share;
    pnl = Math.sign(current.size) * closing * (price - current.entry);
    // A loss can never take more than the margin behind it.
    book.balance += Math.max(0, released + pnl) - fee;
    current.margin -= released;
    current.size += Math.sign(signed) * closing;
    if (Math.abs(current.size) < 1e-9) book.positions.splice(index, 1);
    const rest = size - closing;
    if (rest > 1e-9 && kind !== "Close" && kind !== "Liquidation" && kind !== "Take profit" && kind !== "Stop loss") {
      fill(book, market, side, rest, price, leverage, kind, extra);
      return;
    }
  }
  book.fills.unshift({ id: newId(), market: market.name, side, size, price, fee, pnl, kind, time: Date.now() });
}

export type OrderInput = {
  market: Market;
  side: Side;
  kind: "market" | "limit";
  size: number;
  price?: number;
  leverage: number;
  reduceOnly: boolean;
  tp?: number;
  sl?: number;
};

/** Place a demo order: market orders fill now at the live price, limit orders wait for the price to cross. */
export function placeOrder(owner: string, input: OrderInput) {
  const { market, side, kind, leverage, reduceOnly } = input;
  const book = read(owner);
  let size = input.size;
  if (!(size > 0)) throw new Error("Enter an amount.");
  if (leverage < 1 || leverage > market.maxLeverage) throw new Error(`Leverage is 1x to ${market.maxLeverage}x.`);
  if (reduceOnly) {
    const current = book.positions.find((item) => item.market === market.name);
    if (!current || Math.sign(current.size) === (side === "buy" ? 1 : -1)) throw new Error("Reduce only: there is no opposite position to reduce.");
    size = Math.min(size, Math.abs(current.size));
  }
  const order: OrderView = {
    id: newId(),
    market: market.name,
    side,
    size,
    price: kind === "limit" ? input.price! : market.markPrice,
    leverage,
    reduceOnly,
    createdAt: Date.now(),
    status: "open",
    kind: kind === "market" ? "Market" : "Limit",
    tp: input.tp,
    sl: input.sl,
  };
  if (kind === "limit") {
    if (!(order.price > 0)) throw new Error("Enter a limit price.");
    // Reserve nothing: a limit order is checked against the balance when it fills.
    book.orders.unshift(order);
    write(owner, book);
    return { filled: false };
  }
  fill(book, market, side, size, market.markPrice, leverage, "Market", { tp: input.tp, sl: input.sl });
  book.history.unshift({ ...order, status: "filled", closedAt: Date.now() });
  write(owner, book);
  return { filled: true };
}

export function closePosition(owner: string, market: Market) {
  const book = read(owner);
  const position = book.positions.find((item) => item.market === market.name);
  if (!position) throw new Error("No position to close.");
  fill(book, market, position.size > 0 ? "sell" : "buy", Math.abs(position.size), market.markPrice, 1, "Close");
  write(owner, book);
}

export function cancelOrder(owner: string, id: string) {
  const book = read(owner);
  const order = book.orders.find((item) => item.id === id);
  if (!order) throw new Error("That order is already gone.");
  book.orders = book.orders.filter((item) => item.id !== id);
  book.history.unshift({ ...order, status: "cancelled", closedAt: Date.now() });
  write(owner, book);
}

/** Start the account over at the wallet's current Base USDC. */
export async function resetDemo(owner: string) {
  const start = await baseUsdc(owner);
  write(owner, fresh(start));
  return start;
}

/**
 * Run the account against the latest prices: fill limit orders the price crossed, then take profit, stop loss
 * and liquidation. Returns what happened, for notices.
 */
export function tick(owner: string, markets: Map<string, Market>) {
  const book = saved(owner);
  if (!book) return [];
  const events: string[] = [];
  for (const order of [...book.orders]) {
    const market = markets.get(order.market);
    if (!market) continue;
    const crossed = order.side === "buy" ? market.markPrice <= order.price : market.markPrice >= order.price;
    if (!crossed) continue;
    book.orders = book.orders.filter((item) => item.id !== order.id);
    try {
      fill(book, market, order.side, order.size, order.price, order.leverage ?? 1, "Limit", { tp: order.tp, sl: order.sl });
      book.history.unshift({ ...order, status: "filled", closedAt: Date.now() });
      events.push(`Limit ${order.side} ${market.base} filled`);
    } catch (error) {
      book.history.unshift({ ...order, status: "cancelled", closedAt: Date.now(), reason: error instanceof Error ? error.message : "Could not fill" });
      events.push(`Limit ${order.side} ${market.base} cancelled: not enough balance`);
    }
  }
  for (const position of [...book.positions]) {
    const market = markets.get(position.market);
    if (!market) continue;
    const mark = market.markPrice;
    const long = position.size > 0;
    const close = (kind: string, at: number) => {
      fill(book, market, long ? "sell" : "buy", Math.abs(position.size), at, 1, kind);
      events.push(`${kind}: ${market.base} ${long ? "long" : "short"} closed`);
    };
    if (shouldLiquidate(market, position.size, position.entry, position.margin, mark)) {
      close("Liquidation", liquidationPrice(market, position.size, position.entry, position.margin) ?? mark);
    } else if (position.tp && (long ? mark >= position.tp : mark <= position.tp)) {
      close("Take profit", mark);
    } else if (position.sl && (long ? mark <= position.sl : mark >= position.sl)) {
      close("Stop loss", mark);
    }
  }
  if (events.length) write(owner, book);
  return events;
}

export function view(owner: string, markets: Map<string, Market>): AccountView | null {
  const book = saved(owner);
  if (!book) return null;
  const positions: PositionView[] = book.positions.map((position) => {
    const market = markets.get(position.market);
    const mark = market?.markPrice ?? position.entry;
    const pnl = position.size * (mark - position.entry);
    return {
      market: position.market,
      size: position.size,
      entry: position.entry,
      margin: position.margin,
      leverage: (Math.abs(position.size) * position.entry) / position.margin,
      tp: position.tp,
      sl: position.sl,
      mark,
      notional: Math.abs(position.size) * mark,
      pnl,
      roe: position.margin > 0 ? pnl / position.margin : 0,
      liquidation: market ? liquidationPrice(market, position.size, position.entry, position.margin) : null,
    };
  });
  const marginUsed = positions.reduce((sum, item) => sum + item.margin, 0);
  const unrealized = positions.reduce((sum, item) => sum + item.pnl, 0);
  return {
    owner,
    start: book.start,
    collateral: book.balance,
    equity: book.balance + marginUsed + unrealized,
    marginUsed,
    unrealized,
    positions,
    openOrders: book.orders,
    orderHistory: book.history,
    fills: book.fills,
  };
}

/** The connected wallet's demo account, re-run against every new set of prices. */
export function useDemoAccount(owner: string | null, markets: Map<string, Market>, onEvent: (text: string) => void) {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!owner || saved(owner)) return;
    let live = true;
    queueMicrotask(() => setError(""));
    baseUsdc(owner)
      .then((start) => {
        if (live && !saved(owner)) write(owner, fresh(start));
      })
      .catch((reason) => live && setError(reason instanceof Error ? reason.message : "Could not read your USDC on Base."));
    return () => {
      live = false;
    };
  }, [owner, version]);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    window.addEventListener(CHANGED, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(CHANGED, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  useEffect(() => {
    if (!owner || !markets.size) return;
    for (const event of tick(owner, markets)) onEvent(event);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, markets]);
  const account = useMemo(
    () => (owner ? view(owner, markets) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owner, markets, version],
  );
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  return { account, refresh, loading: Boolean(owner) && !account && !error, error };
}
