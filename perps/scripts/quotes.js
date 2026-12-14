/**
 * Owner script: give every Clanker v5 quote token on Base a price source on the oracle. Safe to re-run; run it again
 * whenever Clanker registers a new quote token (the keeper logs launches whose quote has no source yet).
 *   PRIVATE_KEY=<oracle owner> ORACLE=0x... node scripts/quotes.js        (DRY_RUN=1, or no key, only prints the plan)
 * Deep pools that cannot serve a 10-minute TWAP yet get their observation buffer grown (anyone may do this; it costs
 * gas) and are picked up on the next run.
 */
require("dotenv").config();
const { ethers } = require("ethers");
const { BASE } = require("./addresses");
const { planQuotes } = require("./quote-pools");

async function main() {
  const provider = new ethers.JsonRpcProvider(process.env.BASE_RPC || "https://base-rpc.publicnode.com", BASE.chainId, {
    staticNetwork: true,
  });
  const wallet = process.env.PRIVATE_KEY ? new ethers.Wallet(process.env.PRIVATE_KEY, provider) : null;
  const oracle = process.env.ORACLE
    ? new ethers.Contract(
        process.env.ORACLE,
        [
          "function window() view returns (uint32)",
          "function quoteSources(address) view returns (uint8 kind, address source, address base, uint8 feedDecimals, uint32 maxAge)",
          "function setUniswapV3Sources((address quote, address pool, address base)[])",
        ],
        wallet ?? provider,
      )
    : null;
  const plan = await planQuotes(provider, oracle ? Number(await oracle.window()) : 600);

  console.log(
    `Chainlink: ${plan.chainlink.length}  Uniswap v3: ${plan.v3.length}  needs TWAP history: ${plan.needsHistory.length}  no usable pool: ${plan.noPool.length}`,
  );
  for (const q of plan.needsHistory) console.log("  needs history", q.symbol, q.quote, q.pool, `$${Math.round(q.depth)}`);
  for (const q of plan.noPool) console.log("  no pool", q.symbol, q.quote, `$${Math.round(q.depth)}`);
  if (!oracle) return;

  const todo = [];
  for (const q of plan.v3) {
    const current = await oracle.quoteSources(q.quote);
    if (current.kind === 0n || current.source.toLowerCase() !== q.pool.toLowerCase()) todo.push({ quote: q.quote, pool: q.pool, base: q.base });
  }
  console.log(`${todo.length} sources to set`);
  if (process.env.DRY_RUN || !wallet) return;
  for (let i = 0; i < todo.length; i += 40) {
    const tx = await oracle.setUniswapV3Sources(todo.slice(i, i + 40));
    console.log("set", i, tx.hash);
    await tx.wait();
  }
  // 10 minutes of Base's 2-second blocks is at most 300 observations.
  for (const q of plan.needsHistory) {
    const pool = new ethers.Contract(q.pool, ["function increaseObservationCardinalityNext(uint16)"], wallet);
    const tx = await pool.increaseObservationCardinalityNext(300);
    console.log("grow", q.symbol, tx.hash);
    await tx.wait();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
