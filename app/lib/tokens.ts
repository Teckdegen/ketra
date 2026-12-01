import { network } from "./network";

export type Token = {
  /**
   * "ETH" is the chain's native gas token and "WETH" its wrapped form (HYPE and WHYPE on Elysium); the ids are kept
   * so signed plans and saved settings stay stable. "USDC", or a lowercase contract address for any other token.
   */
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  logo: string;
  address: string | null;
};

export const WETH_ADDRESS: string = network.wrapped;
export const USDC_ADDRESS: string = network.usdc;

export const tokens: Token[] = [
  {
    id: "ETH",
    symbol: network.native.symbol,
    name: network.native.name,
    decimals: network.native.decimals,
    logo: network.native.logo,
    address: null,
  },
  {
    id: "WETH",
    symbol: "WHYPE",
    name: "Wrapped HYPE",
    decimals: 18,
    logo: network.native.logo,
    address: WETH_ADDRESS,
  },
  {
    id: "USDC",
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    logo: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
    address: USDC_ADDRESS,
  },
];

export function isAddress(value: string) {
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function tokenById(id: string) {
  return tokens.find((token) => token.id === id) ?? tokenByAddress(id);
}

export function tokenByAddress(address: string) {
  if (!isAddress(address)) return null;
  return tokens.find((token) => token.address?.toLowerCase() === address.toLowerCase()) ?? null;
}

export function poolAddress(token: Token) {
  return token.address ?? WETH_ADDRESS;
}

export function isWrapPair(a: Token, b: Token) {
  return (a.id === "ETH" && b.id === "WETH") || (a.id === "WETH" && b.id === "ETH");
}
