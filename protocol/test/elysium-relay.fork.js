// Relay routes on a local fork of Elysium mainnet. Nothing is sent to the real chain.
// Run: FORK_ELYSIUM=1 npx hardhat test test/elysium-relay.fork.js
// It mirrors the wallet's Relay plan (app/lib/relay-link.ts, app/lib/spend-relay.ts): amounts are sized so the
// account's 0.5% fee fits inside what the user typed, approvals become the account's own approve action, and they
// are cleared at the end of the batch.
const { expect } = require("chai");
const fs = require("fs");
const { ethers } = require("hardhat");
const { createKeypair, signAuthorization } = require("../js/crypto");
const { v4SwapSteps } = require("../js/robinhood");

const RELAY = "https://api.relay.link";
const NATIVE = ethers.ZeroAddress;
const USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65";
const BASE = 8453;
const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const coder = ethers.AbiCoder.defaultAbiCoder();

const cut = (amount) => (amount * 50n) / 10000n;
const relayable = (amount, native) => (native ? amount - cut(amount) : (amount * 10000n) / 10050n);

const UNIVERSAL_ROUTER = "0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const V4_QUOTER = "0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5";
const WHYPE = "0xbA876237B0F021A6c6D852d6c26E107997cC5E81";
// Pools the wallet routes through: the hookless 0.3% HYPE/USDC pool and the hooked USDC/WHYPE pool (app/lib/network.ts).
const HYPE_USDC = { currency0: NATIVE, currency1: USDC, fee: 3000, tickSpacing: 60, hooks: NATIVE };
const USDC_WHYPE = { currency0: USDC, currency1: WHYPE, fee: 8388608, tickSpacing: 10, hooks: "0xBA9D1F542E82289aA658049Aaa8C575340D43DE3" };

async function v4Quote(pool, zeroForOne, amount) {
  const quoter = new ethers.Contract(V4_QUOTER, ["function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns (uint256,uint256)"], ethers.provider);
  const [out] = await quoter.quoteExactInputSingle.staticCall([[pool.currency0, pool.currency1, pool.fee, pool.tickSpacing, pool.hooks], zeroForOne, amount, "0x"]);
  return out;
}

function helperInitCode() {
  const raw = fs.readFileSync("helpers/f1600_170.hex", "utf8").replace(/\s+/g, "").replace(/^0x/i, "");
  const len = (raw.length / 2).toString(16).padStart(4, "0");
  return "0x61" + len + "600e60003961" + len + "6000f3" + raw;
}

async function quote(body) {
  const response = await fetch(`${RELAY}/quote/v2`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tradeType: "EXACT_INPUT", ...body, amount: body.amount.toString() }),
  });
  const json = await response.json();
  if (!json.steps) throw new Error("relay: " + (json.message || JSON.stringify(json)));
  const calls = [];
  for (const step of json.steps) {
    if (step.kind !== "transaction") throw new Error("relay wants a signature step");
    for (const item of step.items) calls.push({ to: item.data.to, value: BigInt(item.data.value || "0"), data: item.data.data });
  }
  return { calls, out: BigInt(json.details.currencyOut.amount), min: BigInt(json.details.currencyOut.minimumAmount || json.details.currencyOut.amount) };
}

function steps(calls, native, amount) {
  const out = [];
  const opened = [];
  const allow = (target) => ({ action: 9, payload: coder.encode(["address", "bool"], [target, true]) });
  const approve = (token, spender, value) => ({ action: 4, payload: coder.encode(["address", "address", "uint256"], [token, spender, value]) });
  for (const call of calls) {
    if (call.data.toLowerCase().startsWith("0x095ea7b3")) {
      const [spender, value] = coder.decode(["address", "uint256"], "0x" + call.data.slice(10));
      out.push(allow(spender), approve(call.to, spender, value));
      opened.push([call.to, spender]);
      continue;
    }
    const value = native && call.value > 0n ? amount : call.value;
    out.push(allow(call.to), { action: 1, payload: coder.encode(["address", "uint256", "bytes"], [call.to, value, call.data]) });
  }
  for (const [token, spender] of opened) out.push(approve(token, spender, 0n));
  return out;
}

(process.env.FORK_ELYSIUM ? describe : describe.skip)("Uniswap and Relay on an Elysium fork", function () {
  this.timeout(900000);
  let account, keys, feeRecipient, usdc, address;

  async function run(planSteps) {
    const nonce = await account.nonce();
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 1200;
    const message = await account.authorizationMessage(nonce, deadline, 0, planSteps);
    const signature = await signAuthorization(ethers.getBytes(message), keys.secretKey);
    const gas = await account.execute.estimateGas(nonce, deadline, 0, planSteps, signature);
    console.log("      gas", gas.toString());
    await (await account.execute(nonce, deadline, 0, planSteps, signature, { gasLimit: gas + gas / 5n })).wait();
  }

  before(async function () {
    const [signer] = await ethers.getSigners();
    expect((await ethers.provider.getNetwork()).chainId).to.equal(99901n);
    const helper = (await (await signer.sendTransaction({ data: helperInitCode() })).wait()).contractAddress;
    const verifier = await (await ethers.getContractFactory("MLDSA44Verifier")).deploy(helper);
    feeRecipient = ethers.Wallet.createRandom().address;
    const factory = await (await ethers.getContractFactory("KetraFactory")).deploy(await verifier.getAddress(), feeRecipient);
    keys = await createKeypair(Buffer.alloc(32, 7));
    const blob = "0x" + Buffer.from(keys.publicKeyBlob).toString("hex");
    const salt = ethers.id("elysium-fork");
    await (await factory.deployKey(salt, blob)).wait();
    const pkBlob = await factory.predictKey(salt, blob);
    await (await factory.createAccount(salt, pkBlob, { gasLimit: 12_000_000 })).wait();
    address = await factory.predictAccount(salt, pkBlob);
    account = await ethers.getContractAt("KetraAccount", address);
    usdc = await ethers.getContractAt(["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"], USDC);
    await ethers.provider.send("hardhat_setBalance", [address, ethers.toQuantity(ethers.parseEther("3"))]);
    expect(await account.WETH()).to.equal("0xbA876237B0F021A6c6D852d6c26E107997cC5E81");
  });

  it("swaps 1 HYPE to USDC through Relay and pays the 0.5% fee in HYPE", async function () {
    const amount = ethers.parseEther("1");
    const q = await quote({ user: address, recipient: address, originChainId: 99901, destinationChainId: 99901, originCurrency: NATIVE, destinationCurrency: USDC, amount: relayable(amount, true) });
    const before = await ethers.provider.getBalance(address);
    await run(steps(q.calls, true, amount));
    expect(before - (await ethers.provider.getBalance(address))).to.equal(amount);
    expect(await ethers.provider.getBalance(feeRecipient)).to.equal(cut(amount));
    expect(await usdc.balanceOf(address)).to.be.gte(q.min);
    console.log("      got", ethers.formatUnits(await usdc.balanceOf(address), 6), "USDC");
  });

  it("swaps 1 HYPE to USDC on Uniswap v4 through the 0.3% HYPE/USDC pool", async function () {
    const amount = ethers.parseEther("1");
    const out = await v4Quote(HYPE_USDC, true, amount - cut(amount));
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 1200;
    const before = await usdc.balanceOf(address);
    await run(v4SwapSteps({ router: UNIVERSAL_ROUTER, permit2: PERMIT2, pool: HYPE_USDC, zeroForOne: true, amountIn: amount, amountOutMin: (out * 99n) / 100n, deadline }));
    const got = (await usdc.balanceOf(address)) - before;
    expect(got).to.be.gte((out * 99n) / 100n);
    console.log("      got", ethers.formatUnits(got, 6), "USDC from Uniswap v4");
  });

  it("swaps 20 USDC to WHYPE on Uniswap v4 through the dynamic-fee pool, clearing Permit2", async function () {
    const amount = 20_000_000n;
    const wh = await ethers.getContractAt(["function balanceOf(address) view returns (uint256)"], WHYPE);
    const out = await v4Quote(USDC_WHYPE, true, amount - cut(amount));
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 1200;
    await run(v4SwapSteps({ router: UNIVERSAL_ROUTER, permit2: PERMIT2, pool: USDC_WHYPE, zeroForOne: true, amountIn: amount, amountOutMin: (out * 99n) / 100n, deadline }));
    expect(await wh.balanceOf(address)).to.be.gte((out * 99n) / 100n);
    expect(await usdc.allowance(address, PERMIT2)).to.equal(0n);
    console.log("      got", ethers.formatEther(await wh.balanceOf(address)), "WHYPE from Uniswap v4");
  });

  it("bridges USDC out to Base and clears the approval", async function () {
    const amount = await usdc.balanceOf(address);
    const q = await quote({ user: address, recipient: "0x000000000000000000000000000000000000dEaD", originChainId: 99901, destinationChainId: BASE, originCurrency: USDC, destinationCurrency: BASE_USDC, amount: relayable(amount, false) });
    const plan = steps(q.calls, false, amount);
    expect(plan.some((step) => step.action === 4)).to.equal(true);
    await run(plan);
    const left = await usdc.balanceOf(address);
    expect(left).to.be.lt(amount / 1000n + 2n);
    expect(await usdc.balanceOf(feeRecipient)).to.be.gt(0n);
    console.log("      sent", ethers.formatUnits(amount - left, 6), "USDC incl. fee; Base gets about", ethers.formatUnits(q.out, 6));
  });

  it("bridges 0.5 HYPE out to Base as ETH", async function () {
    const amount = ethers.parseEther("0.5");
    const q = await quote({ user: address, recipient: "0x000000000000000000000000000000000000dEaD", originChainId: 99901, destinationChainId: BASE, originCurrency: NATIVE, destinationCurrency: NATIVE, amount: relayable(amount, true) });
    const before = await ethers.provider.getBalance(address);
    await run(steps(q.calls, true, amount));
    expect(before - (await ethers.provider.getBalance(address))).to.equal(amount);
    console.log("      Base gets about", ethers.formatEther(q.out), "ETH");
  });
});
