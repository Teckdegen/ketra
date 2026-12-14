/**
 * Drade keeper. Lists every Clanker v5 token on Base once it is worth $5k or more, keeps the oracle's TWAPs fed, and
 * liquidates. Its key must be a lister on DradePerps (owner calls setLister(keeper, true)).
 *   PRIVATE_KEY=... PERPS=0x... PERPS_FROM_BLOCK=<deploy block> BASE_RPC=... node scripts/keeper.js
 *
 * Where candidates come from, so no launch is missed:
 *   - on-chain: every `Launched` event on the Clanker v5 factory, whatever the quote token (watched for WATCH_DAYS);
 *   - Clanker's public API, sorted by market cap, down to the floor: catches older tokens that grow past $5k later.
 * The contract checks everything again on-chain (real Clanker launch, age, market cap from the pool), so the API is
 * only ever a hint.
 */
require("dotenv").config();
const { ethers } = require("ethers");
const { BASE, CLANKER_API, LAUNCHED_TOPIC } = require("./addresses");

const LOOP_MS = 45_000;
const RECHECK_MS = 5 * 60_000;
const WATCH_DAYS = 7;
const STEP = 2_000;

const provider = new ethers.JsonRpcProvider(process.env.BASE_RPC || "https://base-rpc.publicnode.com", BASE.chainId, { staticNetwork: true });
const wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
const perps = new ethers.Contract(
  process.env.PERPS,
  [
    "function oracle() view returns (address)",
    "function params() view returns (uint16 maxLeverage, uint16 openFeeBps, uint16 closeFeeBps, uint16 maintenanceBps, uint32 maxProfitBps, uint32 borrowBpsPerDay, uint32 minLaunchAge, uint32 lpLock, uint64 minMargin, uint64 liquidatorReward, uint64 defaultMarketCap, uint64 minMarketCap)",
    "function markets(address) view returns (bool listed, bool frozen, uint128 cap, uint128 longOI, uint128 shortOI)",
    "function marketCount() view returns (uint256)",
    "function marketList(uint256) view returns (address)",
    "function listMarket(address) returns (bytes32)",
    "function liquidate(address,address,bool)",
    "function positionOf(address,address,bool) view returns ((uint128,uint128,uint128,uint128,uint64),int256,uint256,int256,bool)",
    "event Opened(address indexed trader, address indexed token, bool isLong, uint256 size, uint256 margin, uint256 price, uint256 fee)",
    "error BelowMarketCap(uint256 marketCap)",
    "error TooYoung()",
    "error AlreadyListed()",
    "error NotLister()",
    "error NoQuoteSource(address quote)",
    "error NotClanker()",
    "error EnforcedPause()",
  ],
  wallet,
);

/** token -> { nextCheck, until } */
const candidates = new Map();
const listed = new Set();
const missingQuotes = new Set();
const traders = new Map(); // token -> Set of "trader:isLong"
let oracle;
let launchesScanned = Number(process.env.FROM_BLOCK || 0);
let positionsScanned = Number(process.env.PERPS_FROM_BLOCK || 0);

const log = (...args) => console.log(new Date().toISOString(), ...args);
const errorName = (error) => {
  try {
    return perps.interface.parseError(error.data ?? error.info?.error?.data)?.name;
  } catch {
    return undefined;
  }
};

function watch(token, until = Date.now() + WATCH_DAYS * 86_400_000) {
  token = ethers.getAddress(token);
  if (listed.has(token)) return;
  const current = candidates.get(token);
  candidates.set(token, { nextCheck: current?.nextCheck ?? 0, until: Math.max(until, current?.until ?? 0) });
}

async function send(label, call) {
  try {
    const tx = await call();
    await tx.wait();
    log(label, tx.hash);
    return true;
  } catch (error) {
    log(label, "failed:", errorName(error) || error.shortMessage || error.message);
    return false;
  }
}

/** Every Clanker v5 launch, on any quote token. */
async function scanLaunches() {
  const head = await provider.getBlockNumber();
  if (!launchesScanned) launchesScanned = head - 43_200; // the last day on a fresh start
  for (let from = launchesScanned + 1; from <= head; from += STEP) {
    const to = Math.min(head, from + STEP - 1);
    const logs = await provider.getLogs({ address: BASE.clankerFactory, topics: [LAUNCHED_TOPIC], fromBlock: from, toBlock: to });
    for (const entry of logs) watch("0x" + entry.topics[1].slice(26));
    launchesScanned = to;
  }
}

/** Clanker v5 tokens at or above the floor, from Clanker's API (sorted by market cap, so it stops at the floor). */
async function scanApi(floor) {
  let cursor = "";
  for (let page = 0; page < 50; page++) {
    const url = `${CLANKER_API}/tokens?type=tax&chainId=${BASE.chainId}&sortBy=market-cap&sort=desc&includeMarket=true&limit=20${cursor ? `&cursor=${cursor}` : ""}`;
    const response = await fetch(url);
    if (response.status === 429 || response.status === 503) return; // try again next loop
    const body = await response.json();
    for (const token of body.data ?? []) {
      const cap = Number(token.related?.market?.marketCap ?? 0);
      if (cap < floor) return;
      if (token.factory_address?.toLowerCase() === BASE.clankerFactory.toLowerCase()) watch(token.contract_address, Date.now() + RECHECK_MS * 2);
    }
    if (!body.cursor || !body.data?.length) return;
    cursor = encodeURIComponent(body.cursor);
  }
}

/** Try each candidate that is due; the contract decides. */
async function listDue() {
  const now = Date.now();
  for (const [token, entry] of candidates) {
    if (entry.nextCheck > now) continue;
    if (entry.until < now) {
      candidates.delete(token);
      continue;
    }
    if ((await perps.markets(token)).listed) {
      listed.add(token);
      candidates.delete(token);
      continue;
    }
    try {
      await perps.listMarket.staticCall(token);
    } catch (error) {
      const name = errorName(error);
      if (name === "NotClanker") candidates.delete(token);
      else if (name === "NoQuoteSource") {
        const quote = perps.interface.parseError(error.data).args[0];
        if (!missingQuotes.has(quote)) log(`quote ${quote} has no price source: run scripts/quotes.js`);
        missingQuotes.add(quote);
      } else if (name !== "BelowMarketCap" && name !== "TooYoung") log("check", token, name || error.shortMessage || error.message);
      entry.nextCheck = now + RECHECK_MS;
      continue;
    }
    if (await send(`list ${token}`, () => perps.listMarket(token))) {
      listed.add(token);
      candidates.delete(token);
    } else entry.nextCheck = now + RECHECK_MS;
  }
}

async function pokeAll() {
  const count = Number(await perps.marketCount());
  for (let i = 0; i < count; i++) {
    const token = await perps.marketList(i);
    listed.add(token);
    await send(`poke ${token}`, () => oracle.poke(token));
  }
}

async function trackPositions() {
  const head = await provider.getBlockNumber();
  if (!positionsScanned) positionsScanned = head - STEP;
  for (let from = positionsScanned + 1; from <= head; from += STEP) {
    const to = Math.min(head, from + STEP - 1);
    for (const entry of await perps.queryFilter(perps.filters.Opened(), from, to)) {
      const set = traders.get(entry.args.token) ?? new Set();
      set.add(`${entry.args.trader}:${entry.args.isLong}`);
      traders.set(entry.args.token, set);
    }
    positionsScanned = to;
  }
}

async function liquidateAll() {
  for (const [token, set] of traders) {
    for (const item of set) {
      const [trader, side] = item.split(":");
      const isLong = side === "true";
      const view = await perps.positionOf(trader, token, isLong).catch(() => null);
      if (!view) continue;
      if (view[0][0] === 0n) set.delete(item);
      else if (view[4]) await send(`liquidate ${trader} ${token}`, () => perps.liquidate(trader, token, isLong));
    }
  }
}

async function main() {
  oracle = new ethers.Contract(await perps.oracle(), ["function poke(address)"], wallet);
  log("keeper", wallet.address, "perps", perps.target);
  let lastApi = 0;
  for (;;) {
    const floor = Number((await perps.params().catch(() => ({ minMarketCap: 5_000n }))).minMarketCap);
    const steps = [scanLaunches, listDue, trackPositions, pokeAll, liquidateAll];
    if (Date.now() - lastApi > RECHECK_MS) {
      steps.unshift(() => scanApi(floor));
      lastApi = Date.now();
    }
    for (const step of steps) await step().catch((error) => log(step.name || "scanApi", "error:", error.shortMessage || error.message));
    await new Promise((resolve) => setTimeout(resolve, LOOP_MS));
  }
}

main();
