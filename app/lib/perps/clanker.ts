/**
 * Clanker v5 tokens on Base, from Clanker's public API (www.clanker.world/api, no key). Drade lists every v5 token
 * worth MIN_MARKET_CAP or more, so the market list is Clanker's v5 tokens sorted by market cap, down to that floor.
 */
import type { Candle, Market, PublicTrade, Timeframe } from "./types";

const API = process.env.CLANKER_API || "https://www.clanker.world/api";
const CHAIN_ID = 8453;
const FACTORY = "0x572e88d3cd7f23e4241eb6cedd96667271bf09a0";
export const MIN_MARKET_CAP = 5_000;
export const MAX_LEVERAGE = 2;
export const ADDRESS = /^0x[0-9a-f]{40}$/;

/** Timeframes Clanker's chart API serves. */
export const CLANKER_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
const RESOLUTION: Partial<Record<Timeframe, string>> = { "1m": "1", "5m": "5", "15m": "15", "1h": "60", "4h": "240", "1d": "1D" };
const FRAME_S: Partial<Record<Timeframe, number>> = { "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400, "1d": 86_400 };

type ApiToken = {
  contract_address: string;
  name: string;
  symbol: string;
  img_url?: string | null;
  pool_address: string;
  pair?: string | null;
  deployed_at?: string | null;
  factory_address?: string | null;
  related?: {
    market?: {
      marketCap?: number;
      priceUsd?: number;
      priceChangePercent24h?: number;
      volume24h?: number;
      liquidityUsd?: number;
      holders?: number;
    } | null;
  } | null;
};

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Clanker answered ${response.status}`);
  return (await response.json()) as T;
}

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** About five significant figures, so tiny meme prices still show their digits. */
function tickFor(price: number) {
  if (!(price > 0)) return 1e-8;
  return 10 ** (Math.floor(Math.log10(price)) - 4);
}

function toMarket(token: ApiToken): Market {
  const market = token.related?.market ?? {};
  const price = num(market.priceUsd);
  const address = token.contract_address.toLowerCase();
  return {
    name: address,
    base: token.symbol || "TOKEN",
    fullName: token.name || token.symbol,
    category: (token.pair || "OTHER").toUpperCase(),
    tickSize: tickFor(price),
    stepSize: 1,
    minSize: 1,
    minNotional: 5,
    markPrice: price,
    change24h: num(market.priceChangePercent24h) / 100,
    volume24hNotional: num(market.volume24h),
    maintenanceMarginFraction: 0.05,
    minLeverage: 1,
    maxLeverage: MAX_LEVERAGE,
    makerFee: 0.001,
    takerFee: 0.001,
    token: {
      address,
      pool: token.pool_address,
      image: token.img_url || null,
      pair: token.pair || "",
      marketCap: num(market.marketCap),
      liquidityUsd: num(market.liquidityUsd),
      holders: market.holders ?? null,
      deployedAt: token.deployed_at ?? null,
    },
  };
}

/** Every Clanker v5 token on Base worth MIN_MARKET_CAP or more, biggest first. */
export function clankerMarkets(): Promise<Market[]> {
  return cached("markets", 10_000, async () => {
    const list: Market[] = [];
    let cursor = "";
    for (let page = 0; page < 25; page++) {
      const query = `type=tax&chainId=${CHAIN_ID}&sortBy=market-cap&sort=desc&includeMarket=true&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const body = await get<{ data?: ApiToken[]; cursor?: string }>(`/tokens?${query}`);
      for (const token of body.data ?? []) {
        if (num(token.related?.market?.marketCap) < MIN_MARKET_CAP) return list;
        if (token.factory_address && token.factory_address.toLowerCase() !== FACTORY) continue;
        if (num(token.related?.market?.priceUsd) > 0) list.push(toMarket(token));
      }
      if (!body.cursor || !body.data?.length) break;
      cursor = body.cursor;
    }
    return list;
  });
}

export async function clankerMarket(address: string) {
  return (await clankerMarkets()).find((item) => item.name === address) ?? null;
}

export async function clankerCandles(address: string, timeframe: Timeframe): Promise<Candle[]> {
  const market = await clankerMarket(address);
  const resolution = RESOLUTION[timeframe];
  const frame = FRAME_S[timeframe];
  if (!market?.token || !resolution || !frame) return [];
  // Align `to` to the forming candle's open so everyone shares Clanker's cache; Clanker refuses a `to` in the future.
  const to = Math.floor(Date.now() / 1000 / frame) * frame;
  const query = `network=base&pool=${market.token.pool}&token=${market.token.address}&resolution=${resolution}&to=${to}&countback=300`;
  return cached(`candles:${query}`, 15_000, async () => {
    const body = await get<{ bars?: { time: number; open: number; high: number; low: number; close: number; volume: number }[] }>(`/tokens/ohlcv?${query}`);
    return (body.bars ?? []).map((bar) => ({ time: bar.time, open: num(bar.open), high: num(bar.high), low: num(bar.low), close: num(bar.close), volume: num(bar.volume) }));
  });
}

export function clankerTrades(address: string): Promise<PublicTrade[]> {
  return cached(`trades:${address}`, 5_000, async () => {
    const body = await get<{ trades?: { id: string; timestamp: number; side: string; amount: number; priceUsd: number }[] }>(
      `/tokens/${address}/trades?chainId=${CHAIN_ID}`,
    );
    return (body.trades ?? []).slice(0, 40).map((trade) => ({
      id: trade.id,
      side: trade.side === "sell" ? ("SELL" as const) : ("BUY" as const),
      price: num(trade.priceUsd),
      size: num(trade.amount),
      time: num(trade.timestamp) * 1000,
    }));
  });
}
