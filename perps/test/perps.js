const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const usd = (n) => ethers.parseUnits(String(n), 6);
const px = (n) => ethers.parseUnits(String(n), 18);
const MAX = ethers.MaxUint256;

describe("DradePerps", () => {
  let owner, lp, alice, bob, keeper, usdc, oracle, perps, token;

  beforeEach(async () => {
    [owner, lp, alice, bob, keeper] = await ethers.getSigners();
    usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy();
    perps = await (await ethers.getContractFactory("DradePerps")).deploy(usdc.target, oracle.target, owner.address);
    token = ethers.Wallet.createRandom().address;

    for (const who of [lp, alice, bob]) {
      await usdc.mint(who.address, usd(1_000_000));
      await usdc.connect(who).approve(perps.target, MAX);
    }
    await perps.setLister(keeper.address, true);
    await oracle.setLaunch(token, (await time.latest()) - 7200);
    await oracle.set(token, px(0.001), px(0.001)); // 1B supply -> $1M market cap
    await perps.connect(keeper).listMarket(token);
    await perps.connect(lp).deposit(usd(100_000));
  });

  describe("listing", () => {
    it("lets admins list a token once", async () => {
      expect((await perps.markets(token)).listed).to.equal(true);
      expect(await perps.marketCount()).to.equal(1n);
      await expect(perps.connect(keeper).listMarket(token)).to.be.revertedWithCustomError(perps, "AlreadyListed");
    });

    it("refuses anyone who is not an admin", async () => {
      const other = ethers.Wallet.createRandom().address;
      await oracle.setLaunch(other, (await time.latest()) - 7200);
      await oracle.set(other, px(0.001), px(0.001));
      await expect(perps.connect(alice).listMarket(other)).to.be.revertedWithCustomError(perps, "NotLister");
      await perps.setLister(keeper.address, false);
      await expect(perps.connect(keeper).listMarket(other)).to.be.revertedWithCustomError(perps, "NotLister");
      await perps.listMarket(other); // the owner always can
    });

    it("lists only tokens worth at least $5k", async () => {
      const small = ethers.Wallet.createRandom().address;
      await oracle.setLaunch(small, (await time.latest()) - 7200);
      await oracle.set(small, px(0.00000499), px(0.00000499)); // $4.99k
      await expect(perps.connect(keeper).listMarket(small)).to.be.revertedWithCustomError(perps, "BelowMarketCap").withArgs(4_990n);
      await oracle.set(small, px(0.000005), px(0.000005)); // $5k
      await perps.connect(keeper).listMarket(small);
    });

    it("refuses tokens younger than minLaunchAge", async () => {
      const fresh = ethers.Wallet.createRandom().address;
      await oracle.setLaunch(fresh, await time.latest());
      await oracle.set(fresh, px(0.001), px(0.001));
      await expect(perps.connect(keeper).listMarket(fresh)).to.be.revertedWithCustomError(perps, "TooYoung");
    });

    it("refuses tokens the oracle cannot verify", async () => {
      await expect(perps.connect(keeper).listMarket(ethers.Wallet.createRandom().address)).to.be.revertedWith("not clanker");
    });
  });

  describe("opening", () => {
    it("opens a 2x long, taking the fee from margin", async () => {
      // fee = 0.1% of 199 = 0.199; net = 99.801; 199 <= 2 * 99.801
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      const p = await perps.positions(await perps.key(alice.address, token, true));
      expect(p.size).to.equal(usd(199));
      expect(p.margin).to.equal(usd(99.801));
      expect(p.entry).to.equal(px(0.001));
      expect(await perps.poolAmount()).to.equal(usd(100_000.199));
      expect(await perps.reserved()).to.equal(usd(99.801) * 5n);
      expect((await perps.markets(token)).longOI).to.equal(usd(199));
    });

    it("never allows more than 2x", async () => {
      await expect(perps.connect(alice).open(token, true, usd(100), usd(200), px(1))).to.be.revertedWithCustomError(perps, "BadSize");
      await expect(perps.connect(alice).open(token, true, usd(4), usd(4), px(1))).to.be.revertedWithCustomError(perps, "BadSize");
    });

    it("allows one long and one short per trader per token", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(150), px(1));
      await expect(perps.connect(alice).open(token, true, usd(100), usd(150), px(1))).to.be.revertedWithCustomError(perps, "PositionExists");
      await perps.connect(alice).open(token, false, usd(100), usd(150), 0);
    });

    it("prices longs at the higher of spot and TWAP, shorts at the lower", async () => {
      await oracle.set(token, px(0.0012), px(0.001));
      await perps.connect(alice).open(token, true, usd(100), usd(100), px(1));
      await perps.connect(bob).open(token, false, usd(100), usd(100), 0);
      expect((await perps.positions(await perps.key(alice.address, token, true))).entry).to.equal(px(0.0012));
      expect((await perps.positions(await perps.key(bob.address, token, false))).entry).to.equal(px(0.001));
    });

    it("enforces the slippage limit", async () => {
      await expect(perps.connect(alice).open(token, true, usd(100), usd(100), px(0.0009))).to.be.revertedWithCustomError(perps, "Slippage");
      await expect(perps.connect(alice).open(token, false, usd(100), usd(100), px(0.0011))).to.be.revertedWithCustomError(perps, "Slippage");
    });

    it("enforces the open-interest cap per side", async () => {
      await perps.setMarket(token, usd(300), false);
      await perps.connect(alice).open(token, true, usd(100), usd(190), px(1));
      await expect(perps.connect(bob).open(token, true, usd(100), usd(150), px(1))).to.be.revertedWithCustomError(perps, "CapReached");
      await perps.connect(bob).open(token, false, usd(100), usd(190), 0);
    });

    it("refuses positions whose max profit the pool cannot fund", async () => {
      const small = await (await ethers.getContractFactory("DradePerps")).deploy(usdc.target, oracle.target, owner.address);
      await usdc.connect(alice).approve(small.target, MAX);
      await usdc.connect(lp).approve(small.target, MAX);
      await small.listMarket(token);
      await small.connect(lp).deposit(usd(400));
      await expect(small.connect(alice).open(token, true, usd(100), usd(100), px(1))).to.be.revertedWithCustomError(small, "PoolTooSmall");
    });

    it("waits for the oracle to warm up", async () => {
      const other = ethers.Wallet.createRandom().address;
      await oracle.setLaunch(other, (await time.latest()) - 7200);
      await oracle.setMarketCap(other, px(50_000));
      await perps.listMarket(other);
      await expect(perps.connect(alice).open(other, true, usd(100), usd(100), px(1))).to.be.revertedWithCustomError(perps, "NotReady");
    });
  });

  describe("closing", () => {
    it("pays a long's profit from the pool", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await oracle.set(token, px(0.0015), px(0.0015)); // +50%
      const before = await usdc.balanceOf(alice.address);
      await perps.connect(alice).close(token, true, 0);
      // margin 99.801 + pnl 99.5 - close fee 0.199 - borrow (a few seconds)
      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(usd(199.102), usd(0.01));
      expect((await perps.markets(token)).longOI).to.equal(0n);
      expect(await perps.reserved()).to.equal(0n);
    });

    it("caps a 100x pump at 5x margin", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await oracle.set(token, px(0.1), px(0.1));
      const before = await usdc.balanceOf(alice.address);
      await perps.connect(alice).close(token, true, 0);
      // margin 99.801 + capped pnl 499.005 - close fee 0.199
      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(usd(598.607), usd(0.01));
    });

    it("sells at the lower of spot and TWAP when closing a long", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(100), px(1));
      await oracle.set(token, px(0.002), px(0.001)); // spot pumped, TWAP flat
      const before = await usdc.balanceOf(alice.address);
      await perps.connect(alice).close(token, true, 0);
      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(usd(99.8), usd(0.01));
    });

    it("moves a losing short's margin to LPs", async () => {
      await perps.connect(bob).open(token, false, usd(100), usd(199), 0);
      const pool = await perps.poolAmount();
      await oracle.set(token, px(0.0011), px(0.0011)); // +10% against the short: -19.9
      await perps.connect(bob).close(token, false, MAX);
      expect((await perps.poolAmount()) - pool).to.be.closeTo(usd(20.099), usd(0.01));
    });

    it("charges the borrow fee over time", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await time.increase(86400);
      const before = await usdc.balanceOf(alice.address);
      await perps.connect(alice).close(token, true, 0);
      // 0.5% a day on 199 = 0.995, close fee 0.199
      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(usd(98.607), usd(0.01));
    });

    it("keeps closing open while paused or frozen", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(100), px(1));
      await perps.pause();
      await perps.setMarket(token, 0, true);
      await expect(perps.connect(bob).open(token, true, usd(100), usd(100), px(1))).to.be.reverted;
      await perps.connect(alice).close(token, true, 0);
    });
  });

  describe("liquidation", () => {
    it("liquidates below maintenance at the TWAP and pays the liquidator", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      // -46% on 199 = -91.54; equity ~ 8.06 < 5% of 199 = 9.95
      await oracle.set(token, px(0.00054), px(0.00054));
      const [, , , , can] = await perps.positionOf(alice.address, token, true);
      expect(can).to.equal(true);
      const before = await usdc.balanceOf(bob.address);
      await perps.connect(bob).liquidate(alice.address, token, true);
      expect((await usdc.balanceOf(bob.address)) - before).to.equal(usd(1));
      expect((await perps.positions(await perps.key(alice.address, token, true))).size).to.equal(0n);
    });

    it("refuses healthy positions, even if spot dips", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await oracle.set(token, px(0.0003), px(0.00095)); // flash dump on spot only
      await expect(perps.connect(bob).liquidate(alice.address, token, true)).to.be.revertedWithCustomError(perps, "NotLiquidatable");
    });

    it("adding margin saves a position", async () => {
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await oracle.set(token, px(0.00054), px(0.00054));
      await perps.connect(alice).addMargin(token, true, usd(50));
      await expect(perps.connect(bob).liquidate(alice.address, token, true)).to.be.revertedWithCustomError(perps, "NotLiquidatable");
    });
  });

  describe("liquidity", () => {
    it("locks fresh deposits, then pays out fees with shares", async () => {
      await expect(perps.connect(lp).withdraw(usd(1))).to.be.revertedWithCustomError(perps, "Locked");
      await expect(perps.connect(lp).transfer(bob.address, usd(1))).to.be.revertedWithCustomError(perps, "Locked");
      await perps.connect(alice).open(token, true, usd(100), usd(199), px(1));
      await perps.connect(alice).close(token, true, 0);
      await time.increase(86400);
      const before = await usdc.balanceOf(lp.address);
      await perps.connect(lp).withdraw(await perps.balanceOf(lp.address));
      // 100,000 + open fee 0.199 + close fee 0.199 (+ tiny borrow)
      expect((await usdc.balanceOf(lp.address)) - before).to.be.closeTo(usd(100_000.398), usd(0.01));
    });

    it("keeps reserved liquidity in the pool", async () => {
      await perps.setMarket(token, usd(50_000), false);
      await perps.connect(alice).open(token, true, usd(10_000), usd(10_000), px(1));
      await time.increase(86400);
      // 9,990 of margin reserves 49,950; only ~50,060 of 100,010 is free.
      await expect(perps.connect(lp).withdraw(await perps.balanceOf(lp.address))).to.be.revertedWithCustomError(perps, "PoolTooSmall");
      await perps.connect(lp).withdraw(usd(40_000));
    });

    it("prices new shares at the pool's value", async () => {
      await perps.connect(bob).open(token, false, usd(100), usd(199), 0);
      await oracle.set(token, px(0.0011), px(0.0011));
      await perps.connect(bob).close(token, false, MAX); // pool +~20
      await perps.connect(alice).deposit(usd(1000));
      const shares = await perps.balanceOf(alice.address);
      expect(shares).to.be.lessThan(usd(1000));
      expect((shares * (await perps.poolAmount())) / (await perps.totalSupply())).to.be.closeTo(usd(1000), 2n);
    });
  });

  describe("owner", () => {
    it("can lower leverage but never raise it above 2x", async () => {
      const p = (await perps.params()).toObject();
      await expect(perps.setParams({ ...p, maxLeverage: 3 })).to.be.revertedWithCustomError(perps, "BadParams");
      await expect(perps.connect(alice).setParams(p)).to.be.revertedWithCustomError(perps, "OwnableUnauthorizedAccount");
      await perps.setParams({ ...p, maxLeverage: 1 });
      expect((await perps.params()).maxLeverage).to.equal(1n);
      await expect(perps.connect(alice).open(token, true, usd(100), usd(150), px(1))).to.be.revertedWithCustomError(perps, "BadSize");
    });

    it("only the owner names listers", async () => {
      await expect(perps.connect(keeper).setLister(alice.address, true)).to.be.revertedWithCustomError(perps, "OwnableUnauthorizedAccount");
    });
  });
});
