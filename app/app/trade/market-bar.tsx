"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Market } from "@/lib/perps/client";
import { compact, decimalsOf, percent, price, theme } from "./format";

const FAVORITES = "ketra-perps-favorites";
const DEFAULT_FAVORITES = ["BTC-USD", "ETH-USD"];

type Tab = "favorites" | "all" | "CRYPTO" | "EQUITIES" | "COMMODITIES" | "INDICES";
type SortKey = "name" | "price" | "change" | "volume";

const TABS: [Tab, string][] = [
  ["favorites", "Favorites"],
  ["all", "All"],
  ["CRYPTO", "Crypto"],
  ["EQUITIES", "Stocks"],
  ["COMMODITIES", "Commodities"],
  ["INDICES", "Indices"],
];

/** Thousand-unit memecoins (kBONK, kPEPE) use the plain coin's icon. */
const THOUSANDS = new Set(["KBONK", "KPEPE", "KSHIB", "KFLOKI", "KLUNC", "KNEIRO", "KDOGS"]);

function logoUrl(market: Market) {
  if (market.category === "CRYPTO") {
    const coin = THOUSANDS.has(market.base.toUpperCase()) ? market.base.slice(1).toUpperCase() : market.base;
    return `https://app.hyperliquid.xyz/coins/${coin}.svg`;
  }
  return `https://financialmodelingprep.com/image-stock/${market.base}.png`;
}

/** Token logo with a letter badge when no logo is published for it. */
export function MarketLogo({ market, size = 28 }: { market: Market; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (failed) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full font-bold"
        style={{ ...style, background: theme.raised, color: theme.text, fontSize: size * 0.36 }}
      >
        {(THOUSANDS.has(market.base.toUpperCase()) ? market.base.slice(1) : market.base).slice(0, 3)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl(market)}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ ...style, background: theme.raised }}
    />
  );
}

function useFavorites() {
  const [favorites, setFavorites] = useState<string[]>(DEFAULT_FAVORITES);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FAVORITES) ?? "null");
      if (Array.isArray(saved)) queueMicrotask(() => setFavorites(saved.filter((item) => typeof item === "string")));
    } catch {}
  }, []);
  function toggle(name: string) {
    setFavorites((current) => {
      const next = current.includes(name) ? current.filter((item) => item !== name) : [...current, name];
      try {
        localStorage.setItem(FAVORITES, JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  return { favorites, toggle };
}

function useCountdown(target: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, target * 1000 - now);
  const minutes = Math.floor(left / 60000);
  const seconds = Math.floor((left % 60000) / 1000);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="shrink-0">
      <p className="text-[11px]" style={{ color: theme.muted }}>{label}</p>
      <p className="mt-0.5 text-[13px] font-medium tabular-nums" style={{ color: color ?? theme.text }}>{value}</p>
    </div>
  );
}

function Star({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill={on ? "#f5a524" : "none"} stroke={on ? "#f5a524" : "currentColor"} strokeWidth="1.8">
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z" strokeLinejoin="round" />
    </svg>
  );
}

export function MarketBar({ market, markets, onMarket }: { market: Market; markets: Market[]; onMarket: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "volume", down: true });
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { favorites, toggle } = useFavorites();
  const places = decimalsOf(market.tickSize);
  const countdown = useCountdown(market.nextFundingAt);
  const changeAbs = market.markPrice - market.markPrice / (1 + market.change24h);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = markets
      .filter((item) => (tab === "favorites" ? favorites.includes(item.name) : tab === "all" ? true : item.category === tab))
      .filter((item) => !needle || `${item.name} ${item.base} ${item.fullName}`.toLowerCase().includes(needle));
    const value = (item: Market) =>
      sort.key === "price" ? item.markPrice : sort.key === "change" ? item.change24h : sort.key === "volume" ? item.volume24hNotional : 0;
    return rows.sort((a, b) => {
      const order = sort.key === "name" ? a.name.localeCompare(b.name) : value(a) - value(b);
      return sort.down ? -order : order;
    });
  }, [markets, tab, favorites, query, sort]);

  const highlighted = Math.min(active, Math.max(0, list.length - 1));

  function show() {
    setOpen(true);
    setQuery("");
    setActive(0);
  }

  function pick(name: string) {
    onMarket(name);
    setOpen(false);
  }

  function onKey(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(list.length - 1, highlighted + (event.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      listRef.current?.querySelector<HTMLElement>(`[data-row="${next}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && list[highlighted]) {
      event.preventDefault();
      pick(list[highlighted].name);
    }
  }

  function sortBy(key: SortKey) {
    setSort((current) => (current.key === key ? { key, down: !current.down } : { key, down: key !== "name" }));
  }

  const header = (key: SortKey, label: string, align: string) => (
    <button
      type="button"
      onClick={() => sortBy(key)}
      className={`flex items-center gap-1 ${align}`}
      style={{ color: sort.key === key ? theme.text : theme.muted }}
    >
      {label}
      {sort.key === key ? <span className="text-[9px]">{sort.down ? "▼" : "▲"}</span> : null}
    </button>
  );

  return (
    <div className="flex items-center gap-6 overflow-x-auto px-4 py-2.5" style={{ background: theme.panel }}>
      <div ref={box} className="shrink-0">
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : show())}
          aria-expanded={open}
          className="flex items-center gap-2.5 rounded-lg px-2 py-1.5"
          style={{ background: open ? theme.raised : "transparent" }}
        >
          <MarketLogo market={market} size={28} />
          <span className="text-[17px] font-semibold" style={{ color: theme.text }}>{market.name.replace("-", "/")}</span>
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4 transition-transform"
            style={{ color: theme.text, transform: open ? "rotate(180deg)" : undefined }}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {open ? (
          <div
            role="dialog"
            aria-label="Markets"
            onKeyDown={onKey}
            className="fixed top-[112px] left-2 z-50 flex max-h-[calc(100vh-128px)] w-[560px] max-w-[calc(100vw-16px)] flex-col rounded-2xl border shadow-2xl sm:left-4"
            style={{ background: theme.panel, borderColor: theme.line, color: theme.text }}
          >
            <div className="flex shrink-0 items-center justify-between px-5 pt-5">
              <p className="text-[16px] font-semibold">Markets</p>
              <p className="text-[13px]" style={{ color: theme.muted }}>{list.length} markets</p>
            </div>
            <label className="mx-5 mt-4 flex shrink-0 items-center gap-2 rounded-xl border px-3" style={{ borderColor: theme.line }}>
              <input
                autoFocus
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                placeholder="Search"
                className="h-11 min-w-0 flex-1 bg-transparent text-[14px] outline-none"
                style={{ color: theme.text }}
              />
              <svg viewBox="0 0 24 24" className="h-5 w-5" style={{ color: theme.muted }} fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </label>

            <div className="mx-5 mt-3 flex shrink-0 gap-5 overflow-x-auto border-b text-[13px]" style={{ borderColor: theme.line }}>
              {TABS.filter(([value]) => value === "favorites" || value === "all" || markets.some((item) => item.category === value)).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setTab(value);
                    setActive(0);
                  }}
                  className="shrink-0 border-b-2 pb-2.5 font-medium"
                  style={{ borderColor: tab === value ? theme.text : "transparent", color: tab === value ? theme.text : theme.muted }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mx-5 grid shrink-0 grid-cols-[1fr_96px_72px_92px] gap-3 px-3 py-2.5 text-[12px]">
              {header("name", "Market", "")}
              {header("price", "Last Price", "justify-end")}
              {header("change", "24h", "justify-end")}
              {header("volume", "24h Volume", "justify-end")}
            </div>

            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-2">
              {list.map((item, index) => {
                const starred = favorites.includes(item.name);
                return (
                  <div
                    key={item.name}
                    data-row={index}
                    role="option"
                    aria-selected={index === highlighted}
                    tabIndex={-1}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => pick(item.name)}
                    className="grid cursor-pointer grid-cols-[1fr_96px_72px_92px] items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] tabular-nums"
                    style={{ background: index === highlighted ? theme.raised : "transparent" }}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        aria-label={starred ? `Remove ${item.name} from favorites` : `Add ${item.name} to favorites`}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(item.name);
                        }}
                        style={{ color: theme.muted }}
                      >
                        <Star on={starred} />
                      </button>
                      <MarketLogo market={item} size={30} />
                      <span className="truncate font-medium">{item.name.replace("-", "/")}</span>
                      <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium" style={{ background: theme.raised, color: theme.text }}>
                        {item.maxLeverage}x
                      </span>
                    </span>
                    <span className="text-right">{price(item.markPrice, decimalsOf(item.tickSize))}</span>
                    <span className="text-right" style={{ color: item.change24h >= 0 ? theme.up : theme.down }}>{percent(item.change24h)}</span>
                    <span className="text-right" style={{ color: theme.muted }}>{item.volume24hNotional > 0 ? compact(item.volume24hNotional) : "--"}</span>
                  </div>
                );
              })}
              {list.length === 0 ? (
                <p className="py-10 text-center text-[13px]" style={{ color: theme.muted }}>
                  {tab === "favorites" && !query ? "Star a market to keep it here." : "No markets match."}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-5 border-t px-5 py-3 text-[12px]" style={{ borderColor: theme.line, color: theme.muted }}>
              {[
                ["↑↓", "Navigate"],
                ["↵", "Select"],
                ["Esc", "Close"],
              ].map(([key, label]) => (
                <span key={label} className="flex items-center gap-2">
                  <kbd className="rounded-md px-1.5 py-0.5 text-[11px] font-medium" style={{ background: theme.raised, color: theme.text }}>{key}</kbd>
                  {label}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <Stat label="Mark" value={price(market.markPrice, places)} />
      <Stat
        label="24h Change"
        value={`${changeAbs >= 0 ? "+" : "-"}${price(Math.abs(changeAbs), places)} / ${percent(market.change24h)}`}
        color={market.change24h >= 0 ? theme.up : theme.down}
      />
      <Stat label="24h Volume" value={compact(market.volume24hNotional)} />
      <Stat label="Open Interest" value={compact(market.openInterest * market.markPrice)} />
      <Stat label="Oracle" value={price(market.oraclePrice, places)} />
      <Stat label="Funding / 1h" value={`${(market.fundingRate * 100).toFixed(4)}%`} color={market.fundingRate >= 0 ? theme.up : theme.down} />
      <Stat label="Next funding" value={countdown} />
    </div>
  );
}
