// Runs against a local copy of Base mainnet: FORK_BASE=1 npx hardhat test test/oracle.fork.js. Sends nothing.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { BASE, CHAINLINK_QUOTES } = require("../scripts/addresses");

const forked = Boolean(process.env.FORK_BASE);
const CLANKER = "0x1bc0c42215582d5A085795f4baDbaC3ff36d1Bcb";
const CLANKER_WETH_1PCT = "0xC1a6FBeDAe68E1472DbB91FE29B51F7a0Bd44F97";

(forked ? describe : describe.skip)("ClankerOracle on a Base fork", function () {
  this.timeout(600_000);
  let owner, alice, keeper, oracle, byQuote;

  /** The newest Clanker v5 launch for each quote token in the last ~2 days of blocks. */
  async function latestLaunches() {
    const factory = new ethers.Contract(
      BASE.clankerFactory,
      ["event Launched(address indexed token, bytes32 indexed poolId, address indexed originalCreator, address quoteToken, uint256 launchSupply, int24 tickSpacing)"],
      ethers.provider,
    );
    const found = {};
    const head = await ethers.provider.getBlockNumber();
    for (let to = head; to > head - 90_000; to -= 5_000) {
      for (const log of (await factory.queryFilter(factory.filters.Launched(), to - 4_999, to)).reverse()) {
        found[log.args.quoteToken] ??= log.args.token;
      }
    }
    return found;
  }

  before(async () => {
    [owner, alice, keeper] = await ethers.getSigners();
    oracle = await (await ethers.getContractFactory("ClankerOracle")).deploy(
      BASE.clankerFactory,
      BASE.clankerHook,
      BASE.stateView,
      BASE.sequencerUptime,
      owner.address,
    );
    for (const [quote, feed, maxAge] of CHAINLINK_QUOTES) await oracle.setChainlinkSource(quote, feed, maxAge);
    byQuote = await latestLaunches();
    console.log("      launches found for quotes:", Object.keys(byQuote).join(", "));
  });

  it("matches Uniswap's own tick math", async () => {
    const harness = await (await ethers.getContractFactory("TickPriceHarness")).deploy();
    const pool = new ethers.Contract(CLANKER_WETH_1PCT, ["function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)"], ethers.provider);
    const { sqrtPriceX96, tick } = await pool.slot0();
    expect(await harness.at(tick)).to.be.lessThanOrEqual(sqrtPriceX96);
    expect(await harness.at(tick + 1n)).to.be.greaterThan(sqrtPriceX96);
    expect(await harness.at(0)).to.equal(1n << 96n);
  });

  it("prices quote tokens from Chainlink", async () => {
    const eth = Number(await oracle.quoteUsd(ethers.ZeroAddress)) / 1e18;
    const usdc = Number(await oracle.quoteUsd(BASE.usdc)) / 1e18;
    const btc = Number(await oracle.quoteUsd(BASE.cbBtc)) / 1e18;
    console.log(`      ETH $${eth.toFixed(2)}  USDC $${usdc.toFixed(4)}  cbBTC $${btc.toFixed(0)}`);
    expect(usdc).to.be.closeTo(1, 0.02);
    expect(btc / eth).to.be.greaterThan(5);
  });

  it("prices a quote token from a Uniswap v3 TWAP", async () => {
    await oracle.setUniswapV3Source(CLANKER, CLANKER_WETH_1PCT, BASE.weth);
    const usd = Number(await oracle.quoteUsd(CLANKER)) / 1e18;
    const pool = new ethers.Contract(CLANKER_WETH_1PCT, ["function slot0() view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, uint8, bool)", "function token0() view returns (address)"], ethers.provider);
    const raw = (Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96) ** 2; // token1 per token0, both 18 decimals
    const ethPerClanker = (await pool.token0()).toLowerCase() === CLANKER.toLowerCase() ? raw : 1 / raw;
    const spot = ethPerClanker * (Number(await oracle.quoteUsd(BASE.weth)) / 1e18);
    console.log(`      CLANKER $${usd.toFixed(4)} (10-min TWAP) vs $${spot.toFixed(4)} spot`);
    expect(usd / spot).to.be.closeTo(1, 0.15);
  });

  it("refuses a v3 source whose base has no Chainlink feed, or a pool of other tokens", async () => {
    await expect(oracle.setUniswapV3Source(CLANKER, CLANKER_WETH_1PCT, CLANKER)).to.be.revertedWithCustomError(oracle, "BadSource");
    await expect(oracle.setUniswapV3Source(BASE.cbBtc, CLANKER_WETH_1PCT, BASE.weth)).to.be.revertedWithCustomError(oracle, "BadSource");
  });

  it("prices a tokenized-stock quote (ANTc) from its USDC pool", async () => {
    const ANTC = "0xb20000000000000000000016e38FD364d271Ba28";
    await oracle.setUniswapV3Source(ANTC, "0x04ECF751338812F20A9412CE51D40321ace7e7A1", BASE.usdc);
    const usd = Number(await oracle.quoteUsd(ANTC)) / 1e18;
    console.log(`      ANTc $${usd.toFixed(2)}`);
    expect(usd).to.be.greaterThan(0);
  });

  it("registers and prices launches on every priced quote token", async () => {
    for (const [quote, token] of Object.entries(byQuote)) {
      if ((await oracle.quoteSources(quote)).kind === 0n) {
        await expect(oracle.register(token)).to.be.revertedWithCustomError(oracle, "NoQuoteSource").withArgs(quote);
        console.log(`      ${quote}: no source yet, waits (as designed)`);
        continue;
      }
      await oracle.register(token);
      const pool = await oracle.pools(token);
      expect(pool.quote).to.equal(quote);
      const spot = Number(await oracle.spot(token)) / 1e18;
      const cap = Number(await oracle.marketCap(token)) / 1e18;
      console.log(`      quote ${quote.slice(0, 8)}: ${token} $${spot.toExponential(3)}, market cap $${Math.round(cap).toLocaleString()}`);
      expect(spot).to.be.greaterThan(0);
    }
  });

  it("rejects tokens that are not Clanker launches", async () => {
    await expect(oracle.register(BASE.usdc)).to.be.revertedWithCustomError(oracle, "NotClanker");
  });

  it("agrees with Clanker's API on a big token's market cap", async () => {
    const response = await fetch(`https://www.clanker.world/api/tokens?type=tax&chainId=8453&sortBy=market-cap&sort=desc&includeMarket=true&limit=1`);
    const top = (await response.json()).data[0];
    const apiCap = Number(top.related.market.marketCap);
    await oracle.register(top.contract_address);
    const cap = Number(await oracle.marketCap(top.contract_address)) / 1e18;
    console.log(`      ${top.symbol}: on-chain $${Math.round(cap).toLocaleString()} vs API $${Math.round(apiCap).toLocaleString()}`);
    expect(cap / apiCap).to.be.closeTo(1, 0.25);
  });

  it("serves a TWAP only after a full window, and ignores close pokes", async () => {
    const token = byQuote[ethers.ZeroAddress];
    expect(await oracle.ready(token)).to.equal(false);
    await expect(oracle.twap(token)).to.be.revertedWithCustomError(oracle, "WarmingUp");
    for (let i = 0; i < 12; i++) {
      await time.increase(60);
      await oracle.poke(token);
    }
    expect(await oracle.ready(token)).to.equal(true);
    expect(Number(await oracle.twap(token)) / Number(await oracle.spot(token))).to.be.closeTo(1, 1e-9);
    const before = await oracle.sampleCount(token);
    await oracle.poke(token);
    await oracle.poke(token);
    expect(await oracle.sampleCount(token)).to.equal(before);
  });

  it("lists only over $5k, by admins, and trades at 2x through DradePerps", async () => {
    const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    const perps = await (await ethers.getContractFactory("DradePerps")).deploy(usdc.target, oracle.target, owner.address);
    await perps.setLister(keeper.address, true);

    // Find a registered launch on each side of the floor.
    let big;
    let small;
    for (const token of Object.values(byQuote)) {
      if ((await oracle.pools(token)).id === ethers.ZeroHash) continue;
      const cap = (await oracle.marketCap(token)) / 10n ** 18n;
      if (cap >= 5_000n) big ??= token;
      else small ??= token;
    }
    const launch = Number(await oracle.launchTime(big ?? small));
    if ((await time.latest()) < launch + 3600) await time.increaseTo(launch + 3600);

    if (small) await expect(perps.connect(keeper).listMarket(small)).to.be.revertedWithCustomError(perps, "BelowMarketCap");
    if (!big) {
      // No recent launch is over $5k on this block: lower the floor to exercise trading.
      const p = (await perps.params()).toObject();
      await perps.setParams({ ...p, minMarketCap: 1 });
      big = small;
    }
    await expect(perps.connect(alice).listMarket(big)).to.be.revertedWithCustomError(perps, "NotLister");
    for (let i = 0; i < 12; i++) {
      await time.increase(60);
      await oracle.poke(big);
    }
    await perps.connect(keeper).listMarket(big);

    await usdc.mint(owner.address, 100_000e6);
    await usdc.approve(perps.target, ethers.MaxUint256);
    await perps.deposit(100_000e6);
    await usdc.mint(alice.address, 1_000e6);
    await usdc.connect(alice).approve(perps.target, ethers.MaxUint256);
    await expect(perps.connect(alice).open(big, true, 100e6, 250e6, ethers.MaxUint256)).to.be.revertedWithCustomError(perps, "BadSize");
    await perps.connect(alice).open(big, true, 100e6, 199e6, ethers.MaxUint256);
    await perps.connect(alice).close(big, true, 0);
    expect(await usdc.balanceOf(alice.address)).to.be.closeTo(999_600_000n, 1_000_000n);
  });
});
