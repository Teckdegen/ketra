import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { getAddress, verifyMessage } from "ethers";
import { HL_CHAIN } from "./hl-exchange";
import { info, markets, type Market } from "./hyperliquid";
import { fromHex, linkMessage, MAX_EXPIRY_MS, messageBytes, traderId, type Envelope, type Side } from "./message";

/**
 * Ketra quantum perps on Hyperliquid mainnet.
 *
 * A trader registers an ML-DSA-44 key (checked here: signature, single-use nonce, expiry) and links the normal
 * wallet that is their Hyperliquid account. Ketra's server holds no trading keys: the browser derives its own
 * Hyperliquid agent key from the wallet seed and sends orders straight to Hyperliquid (lib/perps/trade.ts).
 * Balances, positions, orders and fills are read live from Hyperliquid for the trader's wallet.
 */

const STORE = process.env.KETRA_PERPS_STORE || path.join(process.cwd(), ".data", "perps-mainnet.json");

type Trader = {
  id: string;
  publicKey: string;
  /** The trader's normal wallet: their Hyperliquid account. */
  owner?: string;
  nonce: number;
  createdAt: number;
};

type Store = { traders: Record<string, Trader> };

/** One copy of the store per server process, shared by every route bundle; reloaded if the file changes. */
type Shared = { store: Store | null; stamp: number; queue: Promise<unknown> };
const shared: Shared = ((globalThis as { __ketraPerpsMainnet?: Shared }).__ketraPerpsMainnet ??= { store: null, stamp: 0, queue: Promise.resolve() });

function stampOf() {
  try {
    return statSync(STORE).mtimeMs;
  } catch {
    return 0;
  }
}

function load(): Store {
  const stamp = stampOf();
  if (shared.store && stamp === shared.stamp) return shared.store;
  try {
    shared.store = stamp ? (JSON.parse(readFileSync(STORE, "utf8")) as Store) : { traders: {} };
  } catch {
    shared.store = shared.store ?? { traders: {} };
  }
  shared.stamp = stamp;
  return shared.store;
}

function save() {
  if (!shared.store) return;
  mkdirSync(path.dirname(STORE), { recursive: true });
  const temp = `${STORE}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(shared.store), { mode: 0o600 });
  renameSync(temp, STORE);
  shared.stamp = stampOf();
}

function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = shared.queue.then(work, work);
  shared.queue = next.catch(() => undefined);
  return next;
}

export class PerpsError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function verify(envelope: Envelope, signatureHex: string, publicKeyHex: string) {
  if (!/^(0x)?[0-9a-fA-F]+$/.test(signatureHex) || signatureHex.replace(/^0x/, "").length !== 2420 * 2) {
    throw new PerpsError("That is not an ML-DSA-44 signature.", 401);
  }
  if (!ml_dsa44.verify(fromHex(signatureHex), messageBytes(envelope), fromHex(publicKeyHex))) {
    throw new PerpsError("The ML-DSA-44 signature does not match this trader.", 401);
  }
}

function checkFreshness(trader: Trader | null, envelope: Envelope) {
  const now = Date.now();
  if (!Number.isSafeInteger(envelope.nonce) || !Number.isSafeInteger(envelope.expiry)) throw new PerpsError("Bad nonce or expiry.");
  if (envelope.expiry < now) throw new PerpsError("This signed request expired. Sign it again.", 401);
  if (envelope.expiry > now + MAX_EXPIRY_MS) throw new PerpsError("The expiry is too far in the future.");
  if (trader && envelope.nonce <= trader.nonce) throw new PerpsError("This signed request was already used.", 409);
}

function linkedOwner(id: string, envelope: Envelope, owner?: string, ownerSignature?: string) {
  if (!owner) return undefined;
  let address: string;
  try {
    address = getAddress(owner);
  } catch {
    throw new PerpsError("That wallet address is not valid.");
  }
  let signer = "";
  try {
    signer = verifyMessage(linkMessage(id, address, envelope.nonce), String(ownerSignature ?? ""));
  } catch {}
  if (signer !== address) throw new PerpsError("The wallet signature does not match that wallet.", 401);
  return address.toLowerCase();
}

/** Register a trader's ML-DSA-44 key, optionally linking the normal wallet that is their Hyperliquid account. */
export function register(input: { publicKey: string; envelope: Envelope; signature: string; owner?: string; ownerSignature?: string }) {
  return exclusive(async () => {
    const publicKey = String(input.publicKey ?? "").replace(/^0x/, "").toLowerCase();
    if (!/^[0-9a-f]+$/.test(publicKey) || publicKey.length !== 1312 * 2) throw new PerpsError("That is not an ML-DSA-44 public key.");
    const id = traderId(publicKey);
    if (input.envelope?.trader !== id || input.envelope.action?.type !== "register") throw new PerpsError("Bad register request.");
    const db = load();
    const existing = db.traders[id] ?? null;
    checkFreshness(existing, input.envelope);
    verify(input.envelope, input.signature, publicKey);
    const owner = linkedOwner(id, input.envelope, input.owner, input.ownerSignature);
    if (existing) {
      existing.nonce = input.envelope.nonce;
      if (owner) existing.owner = owner;
      save();
      return { trader: id, owner: existing.owner ?? null, created: false };
    }
    db.traders[id] = { id, publicKey, owner, nonce: input.envelope.nonce, createdAt: Date.now() };
    save();
    return { trader: id, owner: owner ?? null, created: true };
  });
}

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
  trader: string;
  owner: string | null;
  network: string;
  tradingEnabled: boolean;
  agentAddress: string | null;
  collateral: number;
  equity: number;
  marginUsed: number;
  unrealized: number;
  funded: number;
  positions: PositionView[];
  openOrders: OrderView[];
  orderHistory: OrderView[];
  fills: FillView[];
  transfers: { id: string; direction: "in" | "out"; amount: number; counterparty: string; time: number }[];
};

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

type HlPosition = {
  coin: string;
  szi: string;
  entryPx: string;
  positionValue: string;
  unrealizedPnl: string;
  returnOnEquity: string;
  liquidationPx: string | null;
  marginUsed: string;
  leverage: { type: string; value: number };
};

/** The wallet linked to a trader (their Hyperliquid account), or null. Funding only ever goes here. */
export function linkedWallet(id: string) {
  return load().traders[String(id ?? "").toLowerCase()]?.owner ?? null;
}

/** Whether the owner's Hyperliquid account has approved this agent address (and the approval has not expired). */
async function approved(owner: string, agent: string | null) {
  if (!agent) return false;
  const list = await info<{ address: string; validUntil?: number }[]>({ type: "extraAgents", user: owner }, 1500).catch(() => []);
  return (list ?? []).some((item) => item.address.toLowerCase() === agent && (!item.validUntil || item.validUntil > Date.now()));
}

/**
 * A trader's Hyperliquid account: value, positions, open orders, order history and fills, read live. `agent` is the
 * browser's trading key address; trading is enabled when the owner's wallet has approved it on Hyperliquid.
 */
export async function account(id: string, agentAddress?: string | null): Promise<AccountView> {
  const agent = agentAddress && /^0x[0-9a-fA-F]{40}$/.test(agentAddress) ? agentAddress.toLowerCase() : null;
  const db = load();
  const trader = db.traders[id.toLowerCase()];
  if (!trader) throw new PerpsError("Unknown trader. Register first.", 404);
  const base: AccountView = {
    trader: trader.id,
    owner: trader.owner ?? null,
    network: HL_CHAIN,
    tradingEnabled: false,
    agentAddress: agent,
    collateral: 0,
    equity: 0,
    marginUsed: 0,
    unrealized: 0,
    funded: 0,
    positions: [],
    openOrders: [],
    orderHistory: [],
    fills: [],
    transfers: [],
  };
  if (!trader.owner) return base;
  const user = trader.owner;
  const [state, open, fills, history, list, enabled] = await Promise.all([
    info<{ marginSummary?: { accountValue: string; totalMarginUsed: string }; withdrawable?: string; assetPositions?: { position: HlPosition }[] }>(
      { type: "clearinghouseState", user },
      1500,
    ),
    info<{ coin: string; side: string; limitPx: string; sz: string; oid: number; timestamp: number; reduceOnly?: boolean; orderType?: string; triggerPx?: string; isPositionTpsl?: boolean }[]>(
      { type: "frontendOpenOrders", user },
      1500,
    ),
    info<{ coin: string; px: string; sz: string; side: string; time: number; closedPnl: string; fee: string; oid: number; tid: number; dir: string }[]>(
      { type: "userFills", user },
      3000,
    ),
    info<{ order: { coin: string; side: string; limitPx: string; origSz: string; oid: number; timestamp: number; reduceOnly?: boolean; orderType?: string }; status: string; statusTimestamp: number }[]>(
      { type: "historicalOrders", user },
      10000,
    ).catch(() => []),
    markets(),
    approved(user, agent),
  ]);
  const byCoin = new Map(list.map((item) => [item.base, item]));
  const name = (coin: string) => `${coin}-USD`;
  const side = (value: string): Side => (value === "B" ? "buy" : "sell");

  // Take-profit / stop-loss triggers attached to positions.
  const triggers = new Map<string, { tp?: number; sl?: number }>();
  for (const order of open ?? []) {
    if (!order.triggerPx || !order.reduceOnly) continue;
    const entry = triggers.get(order.coin) ?? {};
    if (/take profit/i.test(order.orderType ?? "")) entry.tp = num(order.triggerPx);
    else if (/stop/i.test(order.orderType ?? "")) entry.sl = num(order.triggerPx);
    triggers.set(order.coin, entry);
  }

  const positions: PositionView[] = (state.assetPositions ?? [])
    .map((item) => item.position)
    .filter((position) => num(position.szi) !== 0)
    .map((position) => {
      const size = num(position.szi);
      const notional = num(position.positionValue);
      const marketInfo: Market | undefined = byCoin.get(position.coin);
      return {
        market: name(position.coin),
        size,
        entry: num(position.entryPx),
        margin: num(position.marginUsed),
        leverage: num(position.leverage?.value),
        mark: Math.abs(size) > 0 ? notional / Math.abs(size) : (marketInfo?.markPrice ?? 0),
        notional,
        pnl: num(position.unrealizedPnl),
        roe: num(position.returnOnEquity),
        liquidation: position.liquidationPx ? num(position.liquidationPx) : null,
        ...triggers.get(position.coin),
      };
    });

  return {
    ...base,
    tradingEnabled: enabled,
    collateral: num(state.withdrawable),
    equity: num(state.marginSummary?.accountValue),
    marginUsed: num(state.marginSummary?.totalMarginUsed),
    unrealized: positions.reduce((sum, position) => sum + position.pnl, 0),
    funded: num(state.marginSummary?.accountValue),
    positions,
    openOrders: (open ?? [])
      .filter((order) => !order.isPositionTpsl)
      .map((order) => ({
        id: String(order.oid),
        market: name(order.coin),
        side: side(order.side),
        size: num(order.sz),
        price: num(order.triggerPx) || num(order.limitPx),
        reduceOnly: Boolean(order.reduceOnly),
        createdAt: order.timestamp,
        status: "open" as const,
        kind: order.orderType,
      })),
    orderHistory: (history ?? [])
      .filter((item) => item.status !== "open")
      .slice(0, 100)
      .map((item) => ({
        id: String(item.order.oid),
        market: name(item.order.coin),
        side: side(item.order.side),
        size: num(item.order.origSz),
        price: num(item.order.limitPx),
        reduceOnly: Boolean(item.order.reduceOnly),
        createdAt: item.order.timestamp,
        closedAt: item.statusTimestamp,
        status: item.status === "filled" ? ("filled" as const) : ("cancelled" as const),
        reason: item.status === "filled" || item.status === "canceled" ? undefined : item.status,
        kind: item.order.orderType,
      })),
    fills: (fills ?? []).slice(0, 100).map((fill) => ({
      id: `${fill.tid}`,
      market: name(fill.coin),
      side: side(fill.side),
      size: num(fill.sz),
      price: num(fill.px),
      fee: num(fill.fee),
      pnl: num(fill.closedPnl),
      kind: /liquidat/i.test(fill.dir) ? "liquidation" : fill.dir,
      time: fill.time,
    })),
  };
}
