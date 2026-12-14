"use client";

import { useState } from "react";
import type { AccountView, Market } from "@/lib/perps/client";
import { cancelOrder, closePosition } from "@/lib/perps/demo";
import { dateTime, decimalsOf, percent, price, size, theme, usd } from "./format";
import type { Notice } from "./order-panel";

export type Tab = "positions" | "orders" | "history" | "fills";

export function Positions({
  account,
  markets,
  onMarket,
  onDone,
  onNotice,
  request,
  only,
}: {
  account: AccountView | null;
  markets: Map<string, Market>;
  onMarket: (name: string) => void;
  onDone: () => void;
  onNotice: (notice: Notice) => void;
  /** Ask for a tab from outside (the wallet panel's links); `at` makes a repeat request count. */
  request?: { tab: Tab; at: number } | null;
  /** Show one tab without this panel's own tab bar (the mobile panel has its own). */
  only?: Tab;
}) {
  const [picked, setTab] = useState<Tab>("positions");
  const tab = only ?? picked;
  const [seen, setSeen] = useState(request);
  if (request !== seen) {
    setSeen(request);
    if (request) setTab(request.tab);
  }
  const [busy, setBusy] = useState("");

  async function run(key: string, name: string, work: (market: Market) => unknown, done: string) {
    setBusy(key);
    try {
      const market = markets.get(name);
      if (!market) throw new Error("No live price for that token right now. Try again in a moment.");
      await work(market);
      onNotice({ tone: "ok", text: done });
      onDone();
    } catch (error) {
      onNotice({ tone: "error", text: error instanceof Error ? error.message : "That did not go through." });
    } finally {
      setBusy("");
    }
  }

  const tabs: [Tab, string, number | null][] = [
    ["positions", "Positions", account?.positions.length ?? 0],
    ["orders", "Open Orders", account?.openOrders.length ?? 0],
    ["history", "Order History", null],
    ["fills", "Trade History", null],
  ];
  const head = "px-3 py-2 text-left text-[11px] font-normal whitespace-nowrap";
  const cell = "px-3 py-2 whitespace-nowrap tabular-nums";
  const placesOf = (name: string) => decimalsOf(markets.get(name)?.tickSize ?? 0.01);
  const stepOf = (name: string) => markets.get(name)?.stepSize ?? 1;
  const labelOf = (name: string) => {
    const market = markets.get(name);
    return market ? `${market.base}/USD` : `${name.slice(0, 6)}…${name.slice(-4)}`;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`flex items-center gap-1 overflow-x-auto border-b px-2 ${only ? "hidden" : ""}`} style={{ borderColor: theme.line }}>
        {tabs.map(([value, name, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className="flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium"
            style={{ borderColor: tab === value ? theme.accent : "transparent", color: tab === value ? theme.text : theme.muted }}
          >
            {name}
            {count != null ? <span className="rounded px-1.5 text-[11px]" style={{ background: theme.raised }}>{count}</span> : null}
          </button>
        ))}
      </div>

      {account && account.owner && (tab === "positions" || tab === "orders") ? (
        <div className="flex shrink-0 gap-5 overflow-x-auto border-b px-3 py-2 text-[11px] tabular-nums" style={{ borderColor: theme.line }}>
          {[
            ["Equity", usd(account.equity), theme.text],
            ["Available", usd(account.collateral), theme.text],
            ["Margin used", usd(account.marginUsed), theme.text],
            ["Unrealized PnL", `${account.unrealized >= 0 ? "+" : ""}${usd(account.unrealized)}`, account.unrealized > 0 ? theme.up : account.unrealized < 0 ? theme.down : theme.text],
            ["Margin ratio", account.equity > 0 ? `${((account.marginUsed / account.equity) * 100).toFixed(1)}%` : "—", theme.text],
          ].map(([name, value, color]) => (
            <div key={name} className="shrink-0">
              <p style={{ color: theme.muted }}>{name}</p>
              <p className="mt-0.5 text-[12px] font-medium" style={{ color }}>{value}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto text-[12px]" style={{ color: theme.text }}>
        {!account ? (
          <p className="p-6 text-center" style={{ color: theme.muted }}>Connect your wallet: your balance starts at its USDC on Base. Trades are play money and nothing leaves the wallet.</p>
        ) : tab === "positions" ? (
          account.positions.length ? (
            <table className="w-full">
              <thead style={{ color: theme.muted }}>
                <tr>
                  {["Market", "Size", "Value", "Entry", "Mark", "Liq. price", "Margin", "PnL (ROE)", "TP / SL", ""].map((name) => (
                    <th key={name} className={head}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {account.positions.map((position) => {
                  const places = placesOf(position.market);
                  const long = position.size > 0;
                  return (
                    <tr key={position.market} className="border-t" style={{ borderColor: theme.line }}>
                      <td className={cell}>
                        <button type="button" onClick={() => onMarket(position.market)} className="font-medium">
                          {labelOf(position.market)}
                        </button>
                        <span className="ml-1.5 text-[11px]" style={{ color: long ? theme.up : theme.down }}>
                          {long ? "Long" : "Short"} {Math.round(position.leverage)}x
                        </span>
                      </td>
                      <td className={cell} style={{ color: long ? theme.up : theme.down }}>{size(Math.abs(position.size), stepOf(position.market))}</td>
                      <td className={cell}>{usd(position.notional)}</td>
                      <td className={cell}>{price(position.entry, places)}</td>
                      <td className={cell}>{price(position.mark, places)}</td>
                      <td className={cell} style={{ color: "#f5a524" }}>
                        {position.liquidation ? price(position.liquidation, places) : "—"}
                        {position.liquidation && position.mark > 0 ? (
                          <span className="ml-1 text-[11px]" style={{ color: theme.muted }} title="Distance from the mark price to liquidation">
                            {((Math.abs(position.mark - position.liquidation) / position.mark) * 100).toFixed(1)}% away
                          </span>
                        ) : null}
                      </td>
                      <td className={cell}>{usd(position.margin)}</td>
                      <td className={cell} style={{ color: position.pnl >= 0 ? theme.up : theme.down }}>
                        {usd(position.pnl)} ({percent(position.roe)})
                      </td>
                      <td className={cell} style={{ color: theme.muted }}>
                        {position.tp ? price(position.tp, places) : "—"} / {position.sl ? price(position.sl, places) : "—"}
                      </td>
                      <td className={cell}>
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => run(`close:${position.market}`, position.market, (market) => closePosition(account.owner, market), `${labelOf(position.market)} closed`)}
                          className="rounded-md border px-2.5 py-1 text-[11px] font-medium disabled:opacity-40"
                          style={{ borderColor: theme.line }}
                        >
                          {busy === `close:${position.market}` ? "Closing" : "Close"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Empty text="No open positions" />
          )
        ) : tab === "orders" ? (
          account.openOrders.length ? (
            <table className="w-full">
              <thead style={{ color: theme.muted }}>
                <tr>
                  {["Time", "Market", "Side", "Price", "Size", "Leverage", "Reduce only", ""].map((name) => (
                    <th key={name} className={head}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {account.openOrders.map((order) => (
                  <tr key={order.id} className="border-t" style={{ borderColor: theme.line }}>
                    <td className={cell} style={{ color: theme.muted }}>{dateTime(order.createdAt)}</td>
                    <td className={cell}>{labelOf(order.market)}</td>
                    <td className={cell} style={{ color: order.side === "buy" ? theme.up : theme.down }}>{order.side === "buy" ? "Buy" : "Sell"}</td>
                    <td className={cell}>{price(order.price, placesOf(order.market))}</td>
                    <td className={cell}>{size(order.size, stepOf(order.market))}</td>
                    <td className={cell}>{order.leverage}x</td>
                    <td className={cell}>{order.reduceOnly ? "Yes" : "No"}</td>
                    <td className={cell}>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => run(`cancel:${order.id}`, order.market, () => cancelOrder(account.owner, order.id), "Order cancelled")}
                        className="rounded-md border px-2.5 py-1 text-[11px] font-medium disabled:opacity-40"
                        style={{ borderColor: theme.line }}
                      >
                        {busy === `cancel:${order.id}` ? "Cancelling" : "Cancel"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty text="No open orders" />
          )
        ) : tab === "history" ? (
          account.orderHistory.length ? (
            <table className="w-full">
              <thead style={{ color: theme.muted }}>
                <tr>
                  {["Time", "Market", "Side", "Price", "Size", "Status"].map((name) => (
                    <th key={name} className={head}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {account.orderHistory.map((order) => (
                  <tr key={order.id} className="border-t" style={{ borderColor: theme.line }}>
                    <td className={cell} style={{ color: theme.muted }}>{dateTime(order.closedAt ?? order.createdAt)}</td>
                    <td className={cell}>{labelOf(order.market)}</td>
                    <td className={cell} style={{ color: order.side === "buy" ? theme.up : theme.down }}>{order.side === "buy" ? "Buy" : "Sell"}</td>
                    <td className={cell}>{price(order.price, placesOf(order.market))}</td>
                    <td className={cell}>{size(order.size, stepOf(order.market))}</td>
                    <td className={cell} style={{ color: theme.muted }}>
                      {order.status === "filled" ? "Filled" : `Cancelled${order.reason && order.reason !== "Cancelled by trader" ? ` · ${order.reason}` : ""}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty text="No order history yet" />
          )
        ) : account.fills.length ? (
          <table className="w-full">
            <thead style={{ color: theme.muted }}>
              <tr>
                {["Time", "Market", "Side", "Price", "Size", "Fee", "Realized PnL", "Type"].map((name) => (
                  <th key={name} className={head}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {account.fills.map((fill) => (
                <tr key={fill.id} className="border-t" style={{ borderColor: theme.line }}>
                  <td className={cell} style={{ color: theme.muted }}>{dateTime(fill.time)}</td>
                  <td className={cell}>{labelOf(fill.market)}</td>
                  <td className={cell} style={{ color: fill.side === "buy" ? theme.up : theme.down }}>{fill.side === "buy" ? "Buy" : "Sell"}</td>
                  <td className={cell}>{price(fill.price, placesOf(fill.market))}</td>
                  <td className={cell}>{size(fill.size, stepOf(fill.market))}</td>
                  <td className={cell}>{usd(fill.fee, 4)}</td>
                  <td className={cell} style={{ color: fill.pnl > 0 ? theme.up : fill.pnl < 0 ? theme.down : theme.muted }}>{fill.pnl ? usd(fill.pnl) : "—"}</td>
                  <td className={cell} style={{ color: fill.kind === "liquidation" ? theme.down : theme.muted }}>{label(fill.kind)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="No trades yet" />
        )}
      </div>
    </div>
  );
}

function label(kind: string) {
  return { market: "Market", limit: "Limit", close: "Close", tp: "Take profit", sl: "Stop loss", liquidation: "Liquidation" }[kind] ?? kind;
}

function Empty({ text }: { text: string }) {
  return <p className="p-8 text-center" style={{ color: theme.muted }}>{text}</p>;
}
