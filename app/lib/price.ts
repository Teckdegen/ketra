import { markets } from "./chain";
import { network } from "./network";
import { tokenById, type Token } from "./tokens";

const PRICE_TTL = 60 * 1000;

/** `eth` is the value in the native gas token (HYPE on Elysium); the field name is kept for the wallet API. */
type Value = { eth: number | null; usd: number | null };

let nativeUsdCache: { at: number; price: number | null } | null = null;

function asNumber(amount: bigint, decimals: number) {
  return Number(amount) / 10 ** decimals;
}

/** HYPE/USD from the deepest WHYPE pool DexScreener sees on Elysium. */
export async function ethUsdPrice(): Promise<number | null> {
  if (nativeUsdCache && Date.now() - nativeUsdCache.at < PRICE_TTL) return nativeUsdCache.price;
  const price = (await markets([network.wrapped])).get(network.wrapped.toLowerCase())?.priceUsd ?? null;
  nativeUsdCache = { at: Date.now(), price: price != null && Number.isFinite(price) && price > 0 ? price : null };
  return nativeUsdCache.price;
}

/** USD for one whole unit of the token: HYPE and WHYPE use the HYPE price, USDC is a dollar, else DexScreener. */
async function unitUsd(token: Token, nativeUsd: number | null): Promise<number | null> {
  if (token.id === "ETH" || token.id === "WETH") return nativeUsd;
  if (token.id === "USDC" || token.address?.toLowerCase() === tokenById("USDC")?.address?.toLowerCase()) return 1;
  if (!token.address) return null;
  const price = (await markets([token.address])).get(token.address.toLowerCase())?.priceUsd ?? null;
  return price != null && Number.isFinite(price) && price > 0 ? price : null;
}

export async function valueOf(token: Token, amount: bigint, nativeUsd?: number | null): Promise<Value> {
  if (amount === 0n) return { eth: 0, usd: 0 };
  const native = nativeUsd === undefined ? await ethUsdPrice() : nativeUsd;
  const unit = await unitUsd(token, native);
  if (unit == null) return { eth: null, usd: null };
  const usd = asNumber(amount, token.decimals) * unit;
  return { eth: native && native > 0 ? usd / native : null, usd };
}

export async function valuesOf(entries: { token: Token; amount: bigint }[]): Promise<Map<string, Value>> {
  const native = await ethUsdPrice();
  const addresses = entries.map((entry) => entry.token.address).filter((address): address is string => Boolean(address));
  if (addresses.length) await markets(addresses);
  const result = new Map<string, Value>();
  await Promise.all(entries.map(async ({ token, amount }) => result.set(token.id, await valueOf(token, amount, native))));
  return result;
}
