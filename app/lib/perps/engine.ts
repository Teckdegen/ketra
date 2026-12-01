import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { getAddress, verifyMessage, verifyTypedData } from "ethers";
import { newAgent, openAgent, type SealedAgent } from "./agents";
import {
  approveAgentTypedData,
  cancelAction,
  exchangeError,
  filled,
  HL_CHAIN,
  leverageAction,
  orderAction,
  orderId,
  roundSize,
  sendL1,
  submitApproveAgent,
} from "./hl-exchange";
import { info, market, markets, type Market } from "./hyperliquid";
import { fromHex, linkMessage, MAX_EXPIRY_MS, messageBytes, traderId, type Action, type Envelope, type Side } from "./message";

/**
 * Ketra quantum perps on Hyperliquid mainnet.
 *
 * Every request that touches a trader's account is an envelope signed with that trader's ML-DSA-44 key and checked
 * here first (signature, single-use nonce, expiry). Only then does Ketra sign the matching Hyperliquid action with
 * the trader's agent key, which the trader's own wallet approved once on Hyperliquid. Agents can trade but cannot
 * withdraw or transfer. Balances, positions, orders and fills are read live from Hyperliquid for the trader's wallet.
 */

const STORE = process.env.KETRA_PERPS_STORE || path.join(process.cwd(), ".data", "perps-mainnet.json");
const AGENT_NAME = "ketra";

type Trader = {
  id: string;
  publicKey: string;
  /** The trader's normal wallet: their Hyperliquid account. */
  owner?: string;
  nonce: number;
  createdAt: number;
  agent?: SealedAgent;
  /** sha256 of the ML-DSA-44 signature behind each Hyperliquid order id, to show on fills. */
  signed?: Record<string, string>;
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

const digest = (signature: string) => createHash("sha256").update(fromHex(signature)).digest("hex");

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
      if (owner && owner !== existing.owner) {
        existing.owner = owner;
        delete existing.agent; // a new account needs its own approval
      }
      save();
      return { trader: id, owner: existing.owner ?? null, created: false };
    }
    db.traders[id] = { id, publicKey, owner, nonce: input.envelope.nonce, createdAt: Date.now() };
    save();
    return { trader: id, owner: owner ?? null, created: true };
  });
}

function requireTrading(trader: Trader) {
  if (!trader.owner) throw new PerpsError("Connect your wallet first: it is your Hyperliquid account.");
  if (!trader.agent?.approved) throw new PerpsError("Enable trading first: approve Ketra's agent with your wallet.", 403);
  return openAgent(trader.agent);
}

async function hyperliquid<T>(send: Promise<T & { status: "ok" | "err"; response: unknown }>, fallback: string) {
  const result = await send;
  const error = exchangeError(result);
  if (error) throw new PerpsError(/does not exist/i.test(error) ? "Hyperliquid does not know this agent yet. Enable trading again." : error, 502);
  if (!result) throw new PerpsError(fallback, 502);
  return result;
}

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

async function openPosition(owner: string, coin: string) {
  const state = await info<{ assetPositions?: { position: HlPosition }[] }>({ type: "clearinghouseState", user: owner }, 0);
  return state.assetPositions?.find((item) => item.position.coin === coin)?.position ?? null;
}

async function placeOrder(trader: Trader, action: Extract<Action, { type: "order" }>, signature: string) {
  const agent = requireTrading(trader);
  const info = await market(action.market);
  if (!info) throw new PerpsError("That market is not trading on Hyperliquid right now.");
  if (action.side !== "buy" && action.side !== "sell") throw new PerpsError("Pick long or short.");
  const leverage = Math.floor(Number(action.leverage));
  if (!Number.isFinite(leverage) || leverage < info.minLeverage || leverage > info.maxLeverage) {
    throw new PerpsError(`Leverage on ${info.name} is ${info.minLeverage}x to ${info.maxLeverage}x on Hyperliquid.`);
  }
  const size = roundSize(Number(action.size), info.szDecimals);
  if (!(size > 0)) throw new PerpsError(`Enter a size of at least ${10 ** -info.szDecimals} ${info.base}.`);
  const reference = action.kind === "limit" ? Number(action.price) : info.markPrice;
  if (!(reference > 0)) throw new PerpsError("Enter a valid limit price.");
  if (size * reference < info.minNotional) throw new PerpsError(`Hyperliquid's minimum order is $${info.minNotional}.`);
  const tp = action.tp ? Number(action.tp) : undefined;
  const sl = action.sl ? Number(action.sl) : undefined;
  const long = action.side === "buy";
  if (tp != null && (!(tp > 0) || (long ? tp <= reference : tp >= reference))) throw new PerpsError("Take profit must be above entry for a long and below for a short.");
  if (sl != null && (!(sl > 0) || (long ? sl >= reference : sl <= reference))) throw new PerpsError("Stop loss must be below entry for a long and above for a short.");

  if (!action.reduceOnly) await hyperliquid(sendL1(agent, leverageAction(info, leverage)), "Leverage was not set.");
  const result = await hyperliquid(
    sendL1(agent, orderAction({ market: info, isBuy: long, size, kind: action.kind, price: action.kind === "limit" ? reference : undefined, reduceOnly: action.reduceOnly, tp, sl })),
    "The order was not placed.",
  );
  const oid = orderId(result);
  if (oid != null) (trader.signed ??= {})[String(oid)] = digest(signature);
  if (action.kind === "market" && !filled(result)) throw new PerpsError("The market order did not fill within 5% of the price.");
  return { filled: filled(result), orderId: oid };
}

/** Run one ML-DSA-signed action for a trader. */
export function act(input: { envelope: Envelope; signature: string }) {
  return exclusive(async () => {
    const envelope = input.envelope;
    const db = load();
    const trader = envelope && db.traders[String(envelope.trader).toLowerCase()];
    if (!trader) throw new PerpsError("Unknown trader. Register first.", 404);
    checkFreshness(trader, envelope);
    verify(envelope, input.signature, trader.publicKey);
    trader.nonce = envelope.nonce;
    try {
      const action = envelope.action;
      if (action.type === "order") return await placeOrder(trader, action, input.signature);
      if (action.type === "cancel") {
        const agent = requireTrading(trader);
        const info = action.market ? await market(action.market) : null;
        if (!info) throw new PerpsError("Pick the order's market.");
        await hyperliquid(sendL1(agent, cancelAction(info, Number(action.orderId))), "The order was not cancelled.");
        return {};
      }
      if (action.type === "close") {
        const agent = requireTrading(trader);
        const info = await market(action.market);
        const position = info && (await openPosition(trader.owner!, info.base));
        if (!info || !position || !Number(position.szi)) throw new PerpsError("There is no open position in that market.");
        const size = Math.abs(Number(position.szi));
        const result = await hyperliquid(
          sendL1(agent, orderAction({ market: info, isBuy: Number(position.szi) < 0, size, kind: "market", reduceOnly: true })),
          "The position was not closed.",
        );
        const oid = orderId(result);
        if (oid != null) (trader.signed ??= {})[String(oid)] = digest(input.signature);
        return { filled: filled(result) };
      }
      if (action.type === "agent") {
        if (!trader.owner) throw new PerpsError("Connect your wallet first: it is your Hyperliquid account.");
        if (!trader.agent || !trader.agent.approved) trader.agent = newAgent(AGENT_NAME);
        trader.agent.approvalNonce = Date.now();
        return { agentAddress: trader.agent.address, agentName: trader.agent.name, nonce: trader.agent.approvalNonce, hyperliquidChain: HL_CHAIN };
      }
      throw new PerpsError("Not available on Hyperliquid mainnet: deposit and send funds from your own wallet.");
    } finally {
      save();
    }
  });
}

/**
 * The trader's wallet signed Hyperliquid's ApproveAgent for the agent Ketra created. Check that it really is the
 * trader's wallet, then submit it to Hyperliquid.
 */
export function approveAgent(input: { trader: string; chainId: number; signature: string }) {
  return exclusive(async () => {
    const db = load();
    const trader = db.traders[String(input.trader ?? "").toLowerCase()];
    if (!trader?.owner || !trader.agent?.approvalNonce) throw new PerpsError("Ask for a trading agent first.", 404);
    const chainId = Number(input.chainId);
    if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new PerpsError("Bad chain id.");
    const typed = approveAgentTypedData({ agentAddress: trader.agent.address, agentName: trader.agent.name, nonce: trader.agent.approvalNonce, chainId });
    const types = { "HyperliquidTransaction:ApproveAgent": typed.types["HyperliquidTransaction:ApproveAgent"] };
    let signer = "";
    try {
      signer = verifyTypedData(typed.domain, types, typed.message, input.signature).toLowerCase();
    } catch {}
    if (signer !== trader.owner) throw new PerpsError("That approval was not signed by your wallet.", 401);
    const result = await submitApproveAgent({
      agentAddress: trader.agent.address,
      agentName: trader.agent.name,
      nonce: trader.agent.approvalNonce,
      chainId,
      signature: input.signature,
    });
    const error = exchangeError(result);
    if (error) {
      throw new PerpsError(/deposit/i.test(error) ? "Deposit USDC to your Hyperliquid account first, then enable trading." : error, 502);
    }
    trader.agent.approved = true;
    save();
    return { approved: true, agentAddress: trader.agent.address };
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
  signature?: string;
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
  signature?: string;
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

/** A trader's Hyperliquid account: value, positions, open orders, order history and fills, read live. */
/** The wallet linked to a trader (their Hyperliquid account), or null. Funding only ever goes here. */
export function linkedWallet(id: string) {
  return load().traders[String(id ?? "").toLowerCase()]?.owner ?? null;
}

export async function account(id: string): Promise<AccountView> {
  const db = load();
  const trader = db.traders[id.toLowerCase()];
  if (!trader) throw new PerpsError("Unknown trader. Register first.", 404);
  const base: AccountView = {
    trader: trader.id,
    owner: trader.owner ?? null,
    network: HL_CHAIN,
    tradingEnabled: Boolean(trader.agent?.approved),
    agentAddress: trader.agent?.approved ? trader.agent.address : null,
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
  const [state, open, fills, history, list] = await Promise.all([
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
  ]);
  const signed = trader.signed ?? {};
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
        signature: signed[String(order.oid)],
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
        signature: signed[String(item.order.oid)],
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
      signature: signed[String(fill.oid)],
    })),
  };
}
