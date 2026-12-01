import { formatAmount, parseAmount } from "./amount";
import { resolveToken } from "./chain";
import { network } from "./network";
import { NATIVE, relayableAmount, relayChains, relayPlanCalls, relayQuote, type RelayQuote } from "./relay-link";
import { isWrapPair, type Token } from "./tokens";

/** Quote result for the swap screen. `relay` routes through Relay; `wrap` is HYPE ⇄ WHYPE at 1:1. */
export type SwapQuote = { version: "relay" | "wrap" | null; amountOut: string | null };

/** Any address will do for a price; the real account is used when the plan is prepared. */
const QUOTE_USER = "0x000000000000000000000000000000000000dEaD";

function currencyOf(token: Token) {
  return token.id === "ETH" ? NATIVE : (token.address ?? NATIVE);
}

export async function swapQuote(payId: string, receiveId: string, amountText: string, account?: string): Promise<SwapQuote> {
  const [pay, receive] = await Promise.all([resolveToken(payId), resolveToken(receiveId)]);
  const amount = pay ? parseAmount(amountText, pay.decimals) : null;
  if (!pay || !receive || amount == null || amount === 0n || pay.id === receive.id) return { version: null, amountOut: null };
  if (isWrapPair(pay, receive)) return { version: "wrap", amountOut: formatAmount(amount, receive.decimals) };
  // One retry: Relay occasionally fails a quote it answers a moment later.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const quote = await relaySwap(pay, receive, amount, account ?? QUOTE_USER);
      return { version: "relay", amountOut: formatAmount(quote.amountOut, receive.decimals) };
    } catch {}
  }
  return { version: null, amountOut: null };
}

/** Same-chain swap on Elysium from the account, sized so the account's 0.5% fee fits inside `amount`. */
export async function relaySwap(pay: Token, receive: Token, amount: bigint, account: string): Promise<RelayQuote> {
  const native = pay.id === "ETH";
  return relayQuote({
    user: account,
    recipient: account,
    originChainId: network.chainId,
    destinationChainId: network.chainId,
    originCurrency: currencyOf(pay),
    destinationCurrency: currencyOf(receive),
    amount: relayableAmount(amount, native),
  });
}

/** Bridge out of the account to another chain, to an address the user controls there. */
export async function relayBridgeOut(input: {
  account: string;
  token: Token;
  amount: bigint;
  chainId: number;
  currency: string;
  to: string;
}): Promise<RelayQuote> {
  const native = input.token.id === "ETH";
  return relayQuote({
    user: input.account,
    recipient: input.to,
    originChainId: network.chainId,
    destinationChainId: input.chainId,
    originCurrency: currencyOf(input.token),
    destinationCurrency: input.currency,
    amount: relayableAmount(input.amount, native),
  });
}

export function relayPlan(quote: RelayQuote, pay: Token, amount: bigint) {
  return { kind: "relay", calls: relayPlanCalls(quote, pay.id === "ETH", amount) };
}

export async function destination(chainId: number, currency: string) {
  const chain = (await relayChains()).find((item) => item.id === chainId);
  const coin = chain?.currencies.find((item) => item.address.toLowerCase() === currency.toLowerCase());
  return chain && coin ? { chain, coin } : null;
}
