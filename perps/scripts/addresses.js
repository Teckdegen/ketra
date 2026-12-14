/**
 * Base mainnet (chain 8453). Clanker v5 addresses are from docs.clanker.world/references/deployed-contracts and were
 * checked on-chain (factory code, `Launched` event topic, `creatorRights`, hook `poolConfig`).
 */
const { id } = require("ethers");

const BASE = {
  chainId: 8453,
  usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  weth: "0x4200000000000000000000000000000000000006",
  cbBtc: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
  clankerFactory: "0x572e88D3cD7f23E4241EB6ceDD96667271bF09A0",
  clankerHook: "0x5E320eA6278107968C119942E57d876c5F922AcC",
  clankerV5FirstBlock: 53_331_367,
  poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
  stateView: "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71",
  uniswapV3Factory: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD",
  chainlinkEthUsd: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  chainlinkUsdcUsd: "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B",
  chainlinkCbBtcUsd: "0x07DA0E54543a844a80ABE69c8A12F22B3aA59f9D",
  sequencerUptime: "0xBCF85224fc0756B9Fa45aA7892530B47e10b6433",
};

/** Clanker's public API (no key): GET /api/tokens?type=tax&chainId=8453&sortBy=deployed-at&sort=desc lists v5 launches, newest first. */
const CLANKER_API = "https://www.clanker.world/api";

/** topic0 of Launched(address indexed token, bytes32 indexed poolId, address indexed originalCreator, address quoteToken, uint256 launchSupply, int24 tickSpacing) */
const LAUNCHED_TOPIC = "0x207384e895174175cc774fe7f7457b37c382f27ebf53d37d5257b862f80eaf9c";

/** topic0 of QuoteRegistered(address quoteToken, uint8 decimals, int24 startTick, uint64 revision) on the v5 factory */
const QUOTE_REGISTERED_TOPIC = id("QuoteRegistered(address,uint8,int24,uint64)");

/** Quote tokens priced straight from Chainlink: [quote, feed, max age in seconds]. address(0) is native ETH. */
const CHAINLINK_QUOTES = [
  ["0x0000000000000000000000000000000000000000", BASE.chainlinkEthUsd, 2 * 3600],
  [BASE.weth, BASE.chainlinkEthUsd, 2 * 3600],
  [BASE.usdc, BASE.chainlinkUsdcUsd, 26 * 3600],
  [BASE.cbBtc, BASE.chainlinkCbBtcUsd, 26 * 3600],
];

module.exports = { BASE, CLANKER_API, LAUNCHED_TOPIC, QUOTE_REGISTERED_TOPIC, CHAINLINK_QUOTES };
