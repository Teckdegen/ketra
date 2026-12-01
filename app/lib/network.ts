import { getAddress } from "ethers";

/**
 * The one chain this wallet runs on: Elysium mainnet (Kinetiq's Arbitrum Orbit chain that settles to HyperEVM).
 * Gas is HYPE. Every address or API slug that depends on the chain comes from here.
 */
export const network = {
  name: "Elysium",
  chainId: 99901,
  rpc: "https://rpc.elysium.kinetiq.xyz",
  explorer: "https://elysium.kinetiq.xyz/explorer",
  native: { symbol: "HYPE", name: "HYPE", decimals: 18, logo: "https://assets.relay.link/icons/currencies/hype.png" },
  /** Wrapped HYPE, a WETH9-style contract. KetraAccount.WETH must match it. */
  wrapped: getAddress("0xbA876237B0F021A6c6D852d6c26E107997cC5E81"),
  usdc: getAddress("0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65"),
  /** Slug for DexScreener and GeckoTerminal. */
  dexSlug: "elysium",
  multicall3: getAddress("0xcA11bde05977b3631167028862bE2a173976CA11"),
  /** Uniswap on Elysium, from developers.uniswap.org (v2, v3 and v4 deployment pages, chain 99901). */
  uniswap: {
    v2Router: getAddress("0xE783DE89a7F0408687f051e3E6D0BEb62719EbAd"),
    v3Factory: getAddress("0x1707327F626496A7b5b3872e7E4d2879Df7d7a9f"),
    v3Quoter: getAddress("0x204FAca1764B154221e35c0d20aBb3c525710498"),
    swapRouter02: getAddress("0x2d01411773c8C24805306E89A41F7855C3c4Fe65"),
    v4PoolManager: getAddress("0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1"),
    v4Quoter: getAddress("0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5"),
    universalRouter: getAddress("0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a"),
    permit2: getAddress("0x000000000022D473030F116dDEE9F6B43aC78BA3"),
    /**
     * The deepest v4 pools use hooks, so they are not found by trying the standard fee tiers. Pool keys come from
     * PoolManager Initialize events; liquidity from DexScreener (December 2026). The deep hooked HYPE/USDC pool
     * (0x506F…14C0) is left out: its hook costs ~15M gas per swap.
     */
    v4Pools: [
      // USDC / WHYPE, dynamic fee, ~$870k
      {
        currency0: getAddress("0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65"),
        currency1: getAddress("0xbA876237B0F021A6c6D852d6c26E107997cC5E81"),
        fee: 8388608,
        tick: 10,
        hooks: getAddress("0xBA9D1F542E82289aA658049Aaa8C575340D43DE3"),
      },
    ],
  },
} as const;

export const RPC = process.env.KETRA_RPC || network.rpc;
export const CHAIN_ID = Number(process.env.KETRA_CHAIN_ID || network.chainId);
