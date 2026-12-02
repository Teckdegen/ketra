"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { activeKeys, activeTrader, registerSeed, usePoll, type AccountView, type Market, type Timeframe } from "@/lib/perps/client";
import { readWallets, resetDevice } from "@/lib/wallets";
import { connectWallet, ownerOf } from "@/lib/perps/connect";
import { activeAgent } from "@/lib/perps/trade";
import { useWallet } from "@/lib/perps/wallet-modal";
import { BrandMark } from "../icons";
import { OrderBook } from "./book";
import { Chart, type ChartLine } from "./chart";
import { decimalsOf, theme, type Mode } from "./format";
import { MarketBar } from "./market-bar";
import { OrderPanel, type Notice } from "./order-panel";
import { Positions, type Tab } from "./positions";
import { FundSheet } from "./fund";
import { Profile } from "./profile";

const SAVED = "ketra-perps-market";
const MODE = "ketra-perps-mode";
const BOOK_WIDTH = "ketra-perps-book-width";
const DEFAULT_BOOK = 300;
const clampBook = (value: number) => Math.round(Math.max(220, Math.min(640, value)));

type MobileTab = "book" | "trades" | Tab;
const MOBILE_TABS: [MobileTab, string][] = [
  ["book", "Order Book"],
  ["trades", "Trades"],
  ["positions", "Positions"],
  ["orders", "Orders"],
  ["history", "History"],
  ["fills", "Fills"],
];

/** Light or dark: the trader's pick if they made one, else the device setting, kept in sync with it. */
function useMode() {
  const [mode, setMode] = useState<Mode>("dark");
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(MODE);
    } catch {}
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      if (saved === "light" || saved === "dark") return;
      setMode(query.matches ? "dark" : "light");
    };
    queueMicrotask(() => {
      if (saved === "light" || saved === "dark") {
        setMode(saved);
        setPicked(true);
      } else sync();
    });
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  function toggle() {
    const next: Mode = mode === "dark" ? "light" : "dark";
    setMode(next);
    setPicked(true);
    try {
      localStorage.setItem(MODE, next);
    } catch {}
  }
  return { mode, picked, toggle };
}

export function TradeScreen() {
  const [name, setName] = useState("BTC-USD");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  const [trader, setTrader] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [bookWidth, setBookWidth] = useState(DEFAULT_BOOK);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(BOOK_WIDTH));
      if (saved) queueMicrotask(() => setBookWidth(clampBook(saved)));
    } catch {}
  }, []);
  const [sheet, setSheet] = useState<"buy" | "sell" | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("book");
  /** HYPE funding: how much USDC to land, and what to do once it lands (open the position). */
  const [fund, setFund] = useState<{ need?: number; then?: () => void } | null>(null);
  const openFund = (need?: number, then?: () => void) => setFund({ need, then });
  const [tabRequest, setTabRequest] = useState<{ tab: Tab; at: number } | null>(null);
  const positionsRef = useRef<HTMLElement>(null);

  function showTab(tab: Tab) {
    setTabRequest({ tab, at: Date.now() });
    positionsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const { mode, toggle } = useMode();
  const wallet = useWallet();
  const connectLabel = wallet.address ? "Create quantum key" : "Connect wallet";

  /**
   * No key on this browser yet. First the user picks a wallet in Web3Modal; then that wallet signs once to derive
   * the ML-DSA-44 key and once more to link itself as relayer.
   */
  async function connect() {
    try {
      if (!wallet.address) {
        await wallet.open();
        return;
      }
      await connectWallet();
      setTrader(activeTrader());
      setNotice({ tone: "ok", text: "Wallet connected", detail: "Your ML-DSA-44 key now lives in this browser." });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not connect.";
      setNotice({ tone: "error", text: /rejected|denied|4001/i.test(message) ? "The signature was declined in your wallet." : message });
    }
  }

  useEffect(() => {
    const id = activeTrader();
    let saved = "";
    try {
      saved = localStorage.getItem(SAVED) ?? "";
    } catch {}
    queueMicrotask(() => {
      setTrader(id);
      if (/^[A-Za-z0-9]{1,20}-USD$/.test(saved)) setName(saved);
    });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const marketsPoll = usePoll<{ markets: Market[] }>("/api/perps/markets", 3000);
  // This browser's Hyperliquid trading key, derived from the wallet seed; the server checks it is approved.
  const agent = useMemo(() => (trader ? (activeAgent()?.address.toLowerCase() ?? "") : ""), [trader]);
  const accountPoll = usePoll<AccountView>(trader ? `/api/perps/account?trader=${trader}&agent=${agent}` : null, 2000);
  const missing = /Register first/.test(accountPoll.error);
  const [registering, setRegistering] = useState(false);
  // A wallet made before the perps engine existed has no trader yet: register its ML-DSA-44 key once.
  useEffect(() => {
    if (!missing || registering) return;
    const store = readWallets();
    const seed = store.wallets.find((item) => item.id === store.activeId)?.seed ?? "";
    if (!activeKeys() || !/^[0-9a-f]{64}$/.test(seed)) return;
    let live = true;
    queueMicrotask(() => setRegistering(true));
    registerSeed(seed)
      .then(() => live && accountPoll.refresh())
      .catch((error) => live && setNotice({ tone: "error", text: error instanceof Error ? error.message : "Could not register this key." }))
      .finally(() => live && setRegistering(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  const list = useMemo(() => marketsPoll.data?.markets ?? [], [marketsPoll.data]);
  const byName = useMemo(() => new Map(list.map((item) => [item.name, item])), [list]);
  const market = byName.get(name) ?? list[0] ?? null;
  const account = accountPoll.data;
  // This market's position and resting orders, drawn on the chart.
  const chartLines = useMemo<ChartLine[]>(() => {
    if (!account || !market) return [];
    const lines: ChartLine[] = [];
    const position = account.positions.find((item) => item.market === market.name);
    if (position) {
      const pnl = `${position.pnl >= 0 ? "+" : "-"}$${Math.abs(position.pnl).toFixed(2)}`;
      lines.push({ price: position.entry, title: `${position.size > 0 ? "Long" : "Short"} ${pnl}`, tone: position.pnl >= 0 ? "up" : "down", solid: true });
      if (position.liquidation) lines.push({ price: position.liquidation, title: "Liq.", tone: "warn" });
      if (position.tp) lines.push({ price: position.tp, title: "TP", tone: "up" });
      if (position.sl) lines.push({ price: position.sl, title: "SL", tone: "down" });
    }
    for (const order of account.openOrders) {
      if (order.market === market.name) lines.push({ price: order.price, title: `${order.side === "buy" ? "Buy" : "Sell"} ${order.size}`, tone: "muted" });
    }
    return lines;
  }, [account, market]);
  // The normal wallet linked as relayer: from the engine, or what this browser remembers from connecting.
  const relayer = account?.owner ?? (trader ? ownerOf(trader) : null);

  function choose(next: string) {
    setName(next);
    setPicked(null);
    try {
      localStorage.setItem(SAVED, next);
    } catch {}
  }

  /** Drag the handle left of the order book to resize it; the handle sits on the book's left edge. */
  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = bookWidth;
    const move = (next: PointerEvent) => setBookWidth(clampBook(startWidth - (next.clientX - startX)));
    const stop = (next: PointerEvent) => {
      const final = clampBook(startWidth - (next.clientX - startX));
      setBookWidth(final);
      try {
        localStorage.setItem(BOOK_WIDTH, String(final));
      } catch {}
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  function resetBook() {
    setBookWidth(DEFAULT_BOOK);
    try {
      localStorage.removeItem(BOOK_WIDTH);
    } catch {}
  }

  return (
    <div data-mode={mode} className="trade-root flex min-h-screen flex-col overflow-x-clip" style={{ background: theme.page, color: theme.text }}>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-3 whitespace-nowrap sm:gap-6 sm:px-4" style={{ borderColor: theme.line, background: theme.panel }}>
        <Link href="/" aria-label="Drade" className="flex shrink-0 items-center">
          <BrandMark className="h-7 w-7" />
        </Link>
        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="hidden text-[12px] md:inline" style={{ color: theme.muted }}>
            Quantum ID <span style={{ color: theme.text }}>ML-DSA-44</span>
          </span>
          <Profile
            trader={trader}
            relayer={relayer}
            account={account}
            mode={mode}
            onToggleMode={toggle}
            onDisconnect={() => resetDevice("/")}
            onConnect={connect}
            connectLabel={connectLabel}
            onPortfolio={() => showTab("positions")}
            onActivity={() => showTab("fills")}
            onDeposit={() => (account?.owner ? openFund() : setNotice({ tone: "error", text: "Connect your wallet first." }))}
          />
        </div>
      </header>

      {!market ? (
        <div className="flex flex-1 items-center justify-center text-[14px]" style={{ color: theme.muted }}>
          {marketsPoll.error ? "Hyperliquid did not answer. Retrying…" : "Loading markets…"}
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-px pb-[76px] lg:flex-row lg:items-start lg:pb-0" style={{ background: theme.line }}>
          <div className="flex min-w-0 flex-1 flex-col gap-px">
            <MarketBar market={market} markets={list} onMarket={choose} />
            {/* The chart and book fill the first screen; positions start underneath and the page scrolls. */}
            <div className="flex flex-col gap-px md:h-[calc(100vh-128px)] md:min-h-[560px] md:flex-row">
              <section className="h-[62vh] min-h-[380px] min-w-0 overflow-hidden md:h-auto md:min-h-0 md:flex-1" style={{ background: theme.panel }}>
                <Chart mode={mode} market={market.name} timeframe={timeframe} onTimeframe={setTimeframe} precision={decimalsOf(market.tickSize)} lines={chartLines} />
              </section>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize order book (double-click to reset)"
                onPointerDown={startResize}
                onDoubleClick={resetBook}
                className="group relative hidden w-1.5 shrink-0 cursor-col-resize touch-none md:block"
                style={{ background: theme.panel }}
              >
                <span
                  className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors group-hover:w-0.5"
                  style={{ background: theme.line }}
                />
                <span
                  className="absolute top-1/2 left-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 group-hover:opacity-100"
                  style={{ background: theme.muted }}
                />
              </div>
              <section
                className="hidden overflow-hidden md:block md:h-auto md:w-[var(--book-w)] md:shrink-0"
                style={{ background: theme.panel, ["--book-w" as string]: `${bookWidth}px` }}
              >
                <OrderBook market={market} onPrice={setPicked} />
              </section>
            </div>
            <section ref={positionsRef} className="hidden h-[420px] scroll-mt-2 overflow-hidden md:block" style={{ background: theme.panel }}>
              <Positions account={account} markets={byName} onMarket={choose} onDone={accountPoll.refresh} onNotice={setNotice} request={tabRequest} />
            </section>

            {/* Phones: the book, trades, positions and orders share one tabbed panel under the chart. */}
            <section className="flex h-[520px] flex-col overflow-hidden md:hidden" style={{ background: theme.panel }}>
              <div className="flex shrink-0 gap-1 overflow-x-auto border-b px-2" style={{ borderColor: theme.line }}>
                {MOBILE_TABS.map(([value, label]) => {
                  const count = value === "positions" ? account?.positions.length : value === "orders" ? account?.openOrders.length : undefined;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setMobileTab(value)}
                      className="flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium"
                      style={{ borderColor: mobileTab === value ? theme.text : "transparent", color: mobileTab === value ? theme.text : theme.muted }}
                    >
                      {label}
                      {count ? (
                        <span className="rounded px-1.5 text-[11px]" style={{ background: theme.raised }}>
                          {count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div className="min-h-0 flex-1">
                {mobileTab === "book" || mobileTab === "trades" ? (
                  <OrderBook
                    market={market}
                    only={mobileTab}
                    onPrice={(value) => {
                      setPicked(value);
                      setSheet((current) => current ?? "buy");
                    }}
                  />
                ) : (
                  <Positions
                    account={account}
                    markets={byName}
                    onMarket={choose}
                    onDone={accountPoll.refresh}
                    onNotice={setNotice}
                    only={mobileTab}
                  />
                )}
              </div>
            </section>
          </div>

          <aside
            className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-[320px] lg:shrink-0 lg:overflow-y-auto"
            style={{ background: theme.panel }}
          >
            <OrderPanel key={market.name} market={market} account={account} pickedPrice={picked} onDone={accountPoll.refresh} onNotice={setNotice} onFund={openFund} onConnect={trader ? undefined : connect} connectLabel={connectLabel} />
          </aside>

          {/* Mobile: Buy and Sell open the order form in a sheet. */}
          <div
            className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 border-t px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden"
            style={{ background: theme.panel, borderColor: theme.line }}
          >
            {(["buy", "sell"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setSheet(value)}
                className="h-12 rounded-xl text-[15px] font-semibold"
                style={{ background: value === "buy" ? theme.up : theme.down, color: theme.onSide }}
              >
                {value === "buy" ? "Buy / Long" : "Sell / Short"}
              </button>
            ))}
          </div>

          {sheet ? (
            <div className="fixed inset-0 z-40 flex items-end bg-black/60 lg:hidden" onClick={() => setSheet(null)}>
              <div
                role="dialog"
                aria-label={`${sheet === "buy" ? "Buy" : "Sell"} ${market.name}`}
                onClick={(event) => event.stopPropagation()}
                className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]"
                style={{ background: theme.panel, borderColor: theme.line }}
              >
                <div className="sticky top-0 z-10 flex items-center justify-between border-b px-4 py-3" style={{ background: theme.panel, borderColor: theme.line }}>
                  <span className="text-[15px] font-semibold">{market.name.replace("-", "/")}</span>
                  <button type="button" onClick={() => setSheet(null)} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: theme.raised }}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
                <OrderPanel
                  key={`${market.name}:${sheet}`}
                  market={market}
                  account={account}
                  pickedPrice={picked}
                  initialSide={sheet}
                  onDone={() => {
                    accountPoll.refresh();
                    setSheet(null);
                  }}
                  onNotice={setNotice}
                  onFund={openFund}
                  onConnect={trader ? undefined : connect}
                  connectLabel={connectLabel}
                />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {fund && account ? (
        <FundSheet
          account={account}
          need={fund.need}
          purpose={fund.then ? "Swaps just enough HYPE into USDC on Hyperliquid, then opens your position." : undefined}
          onClose={() => setFund(null)}
          onFunded={() => {
            const then = fund.then;
            setFund(null);
            accountPoll.refresh();
            setNotice({ tone: "ok", text: "USDC landed on Hyperliquid", detail: then ? "Opening your position…" : "Paid in HYPE." });
            then?.();
          }}
        />
      ) : null}

      {notice ? (
        <div
          role="status"
          className="fixed right-4 bottom-24 z-50 max-w-[360px] lg:bottom-4 rounded-xl border px-4 py-3 text-[13px] shadow-2xl"
          style={{ background: theme.raised, borderColor: notice.tone === "ok" ? "rgba(31,199,126,0.4)" : "rgba(240,69,90,0.4)" }}
        >
          <p style={{ color: notice.tone === "ok" ? theme.up : theme.down }} className="font-medium">{notice.text}</p>
          {notice.detail ? <p className="mt-0.5 text-[12px]" style={{ color: theme.muted }}>{notice.detail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
