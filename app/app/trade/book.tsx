"use client";

import { useState } from "react";
import { usePoll, type Book, type Market, type PublicTrade } from "@/lib/perps/client";
import { bookSize, decimalsOf, price, size, theme, time } from "./format";

const ROWS = 12;

export function OrderBook({
  market,
  onPrice,
  only,
}: {
  market: Market;
  onPrice: (value: number) => void;
  /** Show just the book or just trades, without this panel's own tab bar (the mobile panel has its own). */
  only?: "book" | "trades";
}) {
  const [picked, setTab] = useState<"book" | "trades">("book");
  const tab = only ?? picked;
  const book = usePoll<Book>(tab === "book" ? `/api/perps/book?market=${market.name}` : null, 1500);
  const trades = usePoll<{ trades: PublicTrade[] }>(tab === "trades" ? `/api/perps/trades?market=${market.name}` : null, 2500);
  const places = decimalsOf(market.tickSize);

  const asks = (book.data?.asks ?? []).slice(0, ROWS);
  const bids = (book.data?.bids ?? []).slice(0, ROWS);
  const withTotals = (levels: [number, number][]) => {
    let running = 0;
    return levels.map(([p, s]) => {
      running += s;
      return { price: p, size: s, total: running };
    });
  };
  const askRows = withTotals(asks).reverse();
  const bidRows = withTotals(bids);
  const max = Math.max(askRows[0]?.total ?? 0, bidRows[bidRows.length - 1]?.total ?? 0, 1e-12);
  const bestAsk = asks[0]?.[0];
  const bestBid = bids[0]?.[0];
  const spread = bestAsk && bestBid ? bestAsk - bestBid : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`grid grid-cols-2 border-b text-[13px] font-medium ${only ? "hidden" : ""}`} style={{ borderColor: theme.line }}>
        {(["book", "trades"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className="border-b-2 py-2.5"
            style={{ borderColor: tab === value ? theme.accent : "transparent", color: tab === value ? theme.text : theme.muted }}
          >
            {value === "book" ? "Order Book" : "Recent Trades"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 px-3 py-2 text-[11px]" style={{ color: theme.muted }}>
        <span>Price</span>
        <span className="text-right">Size ({market.base})</span>
        <span className="text-right">{tab === "book" ? "Total" : "Time"}</span>
      </div>

      {tab === "book" ? (
        <div className="flex min-h-0 flex-1 flex-col text-[12px] tabular-nums">
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden">
            {askRows.map((row) => (
              <Row key={`a${row.price}`} row={row} max={max} color={theme.down} bar={theme.downBar} places={places} onPrice={onPrice} />
            ))}
          </div>
          <div className="flex items-center justify-between border-y px-3 py-1.5 text-[12px]" style={{ borderColor: theme.line, color: theme.muted }}>
            <span>Spread</span>
            <span>{spread == null ? "—" : price(spread, places)}</span>
            <span>{spread == null || !bestAsk ? "—" : `${((spread / bestAsk) * 100).toFixed(3)}%`}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {bidRows.map((row) => (
              <Row key={`b${row.price}`} row={row} max={max} color={theme.up} bar={theme.upBar} places={places} onPrice={onPrice} />
            ))}
          </div>
          {book.error && !book.data ? <p className="px-3 py-2 text-[12px]" style={{ color: theme.muted }}>Book unavailable</p> : null}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto text-[12px] tabular-nums">
          {(trades.data?.trades ?? []).map((trade) => (
            <div key={trade.id} className="grid grid-cols-3 px-3 py-[3px]">
              <span style={{ color: trade.side === "BUY" ? theme.up : theme.down }}>{price(trade.price, places)}</span>
              <span className="text-right" style={{ color: theme.text }}>{size(trade.size, market.stepSize)}</span>
              <span className="text-right" style={{ color: theme.muted }}>{time(trade.time)}</span>
            </div>
          ))}
          {trades.data && !trades.data.trades.length ? <p className="px-3 py-2" style={{ color: theme.muted }}>No recent trades</p> : null}
        </div>
      )}
    </div>
  );
}

function Row({
  row,
  max,
  color,
  bar,
  places,
  onPrice,
}: {
  row: { price: number; size: number; total: number };
  max: number;
  color: string;
  bar: string;
  places: number;
  onPrice: (value: number) => void;
}) {
  return (
    <button type="button" onClick={() => onPrice(row.price)} className="relative grid w-full grid-cols-3 px-3 py-[3px] text-left hover:bg-white/5">
      <span className="absolute inset-y-0 right-0" style={{ width: `${(row.total / max) * 100}%`, background: bar }} />
      <span className="relative" style={{ color }}>{price(row.price, places)}</span>
      <span className="relative truncate text-right" style={{ color: theme.text }}>{bookSize(row.size)}</span>
      <span className="relative truncate text-right" style={{ color: theme.muted }}>{bookSize(row.total)}</span>
    </button>
  );
}
