/** Shapes shared by the API routes, the demo engine and the trade screen. */

export const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export type Market = {
  /** The token's contract address (lowercase): the market's id. */
  name: string;
  base: string;
  fullName: string;
  /** What the token is paired with on Clanker (ETH, USDC…), used to group the market list. */
  category: string;
  tickSize: number;
  stepSize: number;
  minSize: number;
  minNotional: number;
  markPrice: number;
  change24h: number;
  volume24hNotional: number;
  maintenanceMarginFraction: number;
  minLeverage: number;
  maxLeverage: number;
  makerFee: number;
  takerFee: number;
  token?: {
    address: string;
    pool: string;
    image: string | null;
    pair: string;
    marketCap: number;
    liquidityUsd: number;
    holders: number | null;
    deployedAt: string | null;
  };
};

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type PublicTrade = { id: string; side: "BUY" | "SELL"; price: number; size: number; time: number };

export type Side = "buy" | "sell";

export type PositionView = {
  market: string;
  size: number;
  entry: number;
  margin: number;
  leverage: number;
  tp?: number;
  sl?: number;
  mark: number;
  notional: number;
  pnl: number;
  roe: number;
  liquidation: number | null;
};

export type OrderView = {
  id: string;
  market: string;
  side: Side;
  size: number;
  price: number;
  leverage?: number;
  reduceOnly: boolean;
  createdAt: number;
  status: "open" | "filled" | "cancelled";
  closedAt?: number;
  reason?: string;
  kind?: string;
  tp?: number;
  sl?: number;
};

export type FillView = {
  id: string;
  market: string;
  side: Side;
  size: number;
  price: number;
  fee: number;
  pnl: number;
  kind: string;
  time: number;
};

export type AccountView = {
  /** The connected wallet: it only names the demo account, nothing is ever signed or sent. */
  owner: string;
  /** The wallet's Base USDC when the account was opened or last reset. */
  start: number;
  /** Cash not locked as margin. */
  collateral: number;
  equity: number;
  marginUsed: number;
  unrealized: number;
  positions: PositionView[];
  openOrders: OrderView[];
  orderHistory: OrderView[];
  fills: FillView[];
};
