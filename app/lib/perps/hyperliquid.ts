/**
 * Hyperliquid mainnet public data (api.hyperliquid.xyz/info, no key) is the only source: the market list, prices,
 * funding, open interest, order book, trades, candles, and each market's max leverage and margin rules.
 */
const API = process.env.HYPERLIQUID_API || "https://api.hyperliquid.xyz/info";

export const TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/** Market names look like "BTC-USD" or "kPEPE-USD". */
export const MARKET_NAME = /^[A-Za-z0-9]{1,20}-USD$/;

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

export async function info<T>(body: Record<string, unknown>, ttl: number): Promise<T> {
  const key = JSON.stringify(body);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as Promise<T>;
  const value = (async () => {
    const response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: key,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Hyperliquid answered ${response.status}`);
    return (await response.json()) as T;
  })();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

export type Market = {
  name: string;
  base: string;
  fullName: string;
  category: string;
  tickSize: number;
  stepSize: number;
  minSize: number;
  minNotional: number;
  maxSize: number;
  markPrice: number;
  oraclePrice: number;
  lastPrice: number;
  change24h: number;
  volume24hNotional: number;
  openInterest: number;
  fundingRate: number;
  nextFundingAt: number;
  maintenanceMarginFraction: number;
  minLeverage: number;
  /** Hyperliquid's live max leverage for the market. */
  maxLeverage: number;
  /** Hyperliquid's asset number (its index in the perp universe), used in every order. */
  assetId: number;
  /** Size decimals on Hyperliquid; prices get at most 6 − szDecimals decimals and 5 significant figures. */
  szDecimals: number;
  makerFee: number;
  takerFee: number;
  liquidationFee: number;
};

type Universe = { name: string; szDecimals: number; maxLeverage: number; isDelisted?: boolean };
type Ctx = { markPx: string; oraclePx: string; midPx: string | null; prevDayPx: string; dayNtlVlm: string; openInterest: string; funding: string };

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Hyperliquid prices have at most 5 significant figures and at most 6 − szDecimals decimals. */
function priceDecimals(price: number, szDecimals: number) {
  if (!(price > 0)) return Math.max(0, 6 - szDecimals);
  return Math.max(0, Math.min(6 - szDecimals, 4 - Math.floor(Math.log10(price))));
}

function toMarket(asset: Universe, ctx: Ctx, assetId: number): Market {
  const mark = num(ctx.markPx);
  const prev = num(ctx.prevDayPx);
  const decimals = priceDecimals(mark, asset.szDecimals);
  const step = 10 ** -asset.szDecimals;
  const maxLeverage = Math.max(1, asset.maxLeverage);
  return {
    name: `${asset.name}-USD`,
    base: asset.name,
    fullName: asset.name,
    category: "CRYPTO",
    tickSize: 10 ** -decimals,
    stepSize: step,
    minSize: step,
    minNotional: 10,
    maxSize: 1e12,
    markPrice: mark,
    oraclePrice: num(ctx.oraclePx),
    lastPrice: num(ctx.midPx ?? ctx.markPx),
    change24h: prev > 0 ? (mark - prev) / prev : 0,
    volume24hNotional: num(ctx.dayNtlVlm),
    openInterest: num(ctx.openInterest),
    fundingRate: num(ctx.funding),
    // Hyperliquid pays funding every hour, on the hour.
    nextFundingAt: Math.ceil(Date.now() / 3_600_000) * 3600,
    // Hyperliquid's maintenance margin is half the initial margin at max leverage.
    maintenanceMarginFraction: 1 / (2 * maxLeverage),
    minLeverage: 1,
    maxLeverage,
    assetId,
    szDecimals: asset.szDecimals,
    makerFee: 0.00015,
    takerFee: 0.00045,
    liquidationFee: 0,
  };
}

/** Hyperliquid mainnet's live perp markets, with Hyperliquid's own leverage and margin rules. */
export async function markets(): Promise<Market[]> {
  const [meta, ctxs] = await info<[{ universe: Universe[] }, Ctx[]]>({ type: "metaAndAssetCtxs" }, 2000);
  const list: Market[] = [];
  meta.universe.forEach((asset, index) => {
    const ctx = ctxs[index];
    if (asset.isDelisted || !ctx || !(num(ctx.markPx) > 0)) return;
    list.push(toMarket(asset, ctx, index));
  });
  return list;
}

export async function market(name: string) {
  return (await markets()).find((item) => item.name === name) ?? null;
}

const coinOf = (name: string) => name.replace(/-USD$/, "");

export type Level = [price: number, size: number];
export type Book = { bids: Level[]; asks: Level[] };

export async function book(name: string): Promise<Book> {
  const body = await info<{ levels?: { px: string; sz: string }[][] }>({ type: "l2Book", coin: coinOf(name) }, 1000);
  const side = (rows?: { px: string; sz: string }[]) => (rows ?? []).map((row) => [num(row.px), num(row.sz)] as Level);
  return { bids: side(body.levels?.[0]), asks: side(body.levels?.[1]) };
}

export type PublicTrade = { id: string; side: "BUY" | "SELL"; price: number; size: number; time: number };

export async function trades(name: string): Promise<PublicTrade[]> {
  const rows = await info<{ side: string; px: string; sz: string; time: number; tid: number }[]>({ type: "recentTrades", coin: coinOf(name) }, 2000);
  return (rows ?? [])
    .map((row) => ({ id: String(row.tid), side: row.side === "A" ? ("SELL" as const) : ("BUY" as const), price: num(row.px), size: num(row.sz), time: row.time }))
    .sort((a, b) => b.time - a.time)
    .slice(0, 40);
}

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

const FRAME_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
  "1w": 604_800_000,
};

export async function candles(name: string, timeframe: Timeframe): Promise<Candle[]> {
  // Align the window so everyone shares the short cache.
  const end = Math.ceil(Date.now() / 5000) * 5000;
  const rows = await info<{ t: number; o: string; h: string; l: string; c: string; v: string }[]>(
    { type: "candleSnapshot", req: { coin: coinOf(name), interval: timeframe, startTime: end - FRAME_MS[timeframe] * 300, endTime: end } },
    5000,
  );
  return (rows ?? [])
    .map((row) => ({ time: Math.floor(row.t / 1000), open: num(row.o), high: num(row.h), low: num(row.l), close: num(row.c), volume: num(row.v) }))
    .sort((a, b) => a.time - b.time);
}
