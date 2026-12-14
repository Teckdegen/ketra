/**
 * Finds a price source for every quote token Clanker v5 has registered on Base. Quote tokens with a Chainlink feed use
 * it; every other one gets its deepest Uniswap v3 pool against USDC or WETH, if that pool holds at least
 * MIN_DEPTH_USD of USDC/WETH. Pools that cannot serve the TWAP window yet are reported separately.
 */
const { ethers } = require("ethers");
const { BASE, QUOTE_REGISTERED_TOPIC, CHAINLINK_QUOTES } = require("./addresses");

const FEES = [100, 500, 3000, 10000];
const MIN_DEPTH_USD = 5_000;
const STEP = 50_000;
const erc20 = ["function balanceOf(address) view returns (uint256)", "function symbol() view returns (string)"];

const QUOTES_DOC = "https://docs.clanker.world/references/supported-quote-tokens.md";

/** Base quote addresses listed in Clanker's docs (the "Base: 8453" section of the v5 table). */
async function documentedQuotes() {
  const text = await (await fetch(QUOTES_DOC)).text();
  const start = text.indexOf("### Base: 8453");
  const end = text.indexOf("\n### ", start + 10);
  if (start < 0) throw new Error("Clanker's quote token page changed: no Base section");
  return [...new Set(text.slice(start, end < 0 ? undefined : end).match(/0x[0-9a-fA-F]{40}/g) ?? [])].map((a) => ethers.getAddress(a));
}

/**
 * Every quote token the v5 factory has registered right now, plus native ETH. Candidates come from Clanker's docs and
 * from the factory's QuoteRegistered events (as far back as the RPC serves logs; set QUOTES_FROM_BLOCK and an archive
 * BASE_RPC to scan from the start). Each candidate is then confirmed on-chain with quoteConfig().
 */
async function registeredQuotes(provider) {
  const factory = new ethers.Contract(
    BASE.clankerFactory,
    ["function quoteConfig(address) view returns (bool registered, uint8 quoteDecimals, int24 startTickToken0Frame)"],
    provider,
  );
  const candidates = new Set(await documentedQuotes().catch((error) => (console.warn("docs:", error.message), [])));
  const head = await provider.getBlockNumber();
  const first = Number(process.env.QUOTES_FROM_BLOCK || head - 400_000);
  for (let from = first; from <= head; from += STEP) {
    const logs = await provider
      .getLogs({ address: BASE.clankerFactory, topics: [QUOTE_REGISTERED_TOPIC], fromBlock: from, toBlock: Math.min(head, from + STEP - 1) })
      .catch(() => []);
    for (const log of logs) {
      const [quote] = ethers.AbiCoder.defaultAbiCoder().decode(["address", "uint8", "int24", "uint64"], log.data);
      candidates.add(ethers.getAddress(quote));
    }
  }
  const live = [ethers.ZeroAddress];
  for (const quote of candidates) {
    if (quote === ethers.ZeroAddress) continue;
    if ((await factory.quoteConfig(quote)).registered) live.push(quote);
  }
  return live;
}

/** The deepest USDC or WETH Uniswap v3 pool for `quote`, and whether it can serve a `window`-second TWAP now. */
async function bestPool(provider, quote, ethUsd, window) {
  const v3 = new ethers.Contract(BASE.uniswapV3Factory, ["function getPool(address,address,uint24) view returns (address)"], provider);
  let best = null;
  for (const [base, usdPerUnit, decimals] of [
    [BASE.usdc, 1, 6],
    [BASE.weth, ethUsd, 18],
  ]) {
    for (const fee of FEES) {
      const pool = await v3.getPool(quote, base, fee);
      if (pool === ethers.ZeroAddress) continue;
      const balance = await new ethers.Contract(base, erc20, provider).balanceOf(pool);
      const depth = Number(ethers.formatUnits(balance, decimals)) * usdPerUnit;
      if (best && depth <= best.depth) continue;
      const observer = new ethers.Contract(pool, ["function observe(uint32[]) view returns (int56[],uint160[])"], provider);
      const twapReady = await observer.observe([window, 0]).then(
        () => true,
        () => false,
      );
      best = { pool, base, fee, depth, twapReady };
    }
  }
  return best;
}

/** Sort every registered quote token into: Chainlink, ready v3 pool, v3 pool needing more history, or no usable pool. */
async function planQuotes(provider, window = 600) {
  const feed = new ethers.Contract(BASE.chainlinkEthUsd, ["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"], provider);
  const ethUsd = Number((await feed.latestRoundData())[1]) / 1e8;
  const chainlink = new Set(CHAINLINK_QUOTES.map(([quote]) => quote.toLowerCase()));
  const plan = { chainlink: [], v3: [], needsHistory: [], noPool: [] };
  for (const quote of await registeredQuotes(provider)) {
    if (chainlink.has(quote.toLowerCase())) {
      plan.chainlink.push(quote);
      continue;
    }
    const best = await bestPool(provider, quote, ethUsd, window);
    const symbol = await new ethers.Contract(quote, erc20, provider).symbol().catch(() => "?");
    if (!best || best.depth < MIN_DEPTH_USD) plan.noPool.push({ quote, symbol, depth: best?.depth ?? 0 });
    else if (!best.twapReady) plan.needsHistory.push({ quote, symbol, ...best });
    else plan.v3.push({ quote, symbol, ...best });
  }
  return plan;
}

module.exports = { registeredQuotes, bestPool, planQuotes, MIN_DEPTH_USD };
