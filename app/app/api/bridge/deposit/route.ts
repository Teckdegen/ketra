import { formatAmount, normalizeAmountInput, parseAmount } from "@/lib/amount";
import { allow } from "@/lib/limit";
import { network } from "@/lib/network";
import { relayQuote } from "@/lib/relay-link";
import { destination } from "@/lib/relay-trade";

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

type Body = { account?: string; chain?: string; currency?: string; receive?: string; amount?: string; refundTo?: string };

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

/**
 * Bridge in: Relay hands out a one-time deposit address on the origin chain. Whatever arrives there is bridged to the
 * account on Elysium. Nothing is signed by the account, so this needs no owner key.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body?.account || !ADDRESS.test(body.account)) return bad("This wallet has no account yet.");
  if (!body.refundTo || !ADDRESS.test(body.refundTo)) return bad("Enter your address on that chain for refunds.");
  if (!allow("bridge", request, 30, 60 * 1000)) return bad("Too many requests. Wait a moment.", 429);
  const chainId = Number(body.chain);
  if (!Number.isInteger(chainId) || chainId === network.chainId) return bad("Pick the chain you are bridging from.");
  const [origin, target] = await Promise.all([
    destination(chainId, body.currency ?? ""),
    destination(network.chainId, body.receive ?? ""),
  ]);
  if (!origin) return bad("Relay does not bridge that token from that chain.");
  if (!target) return bad(`Relay does not deliver that token on ${network.name}.`);
  const amount = parseAmount(normalizeAmountInput((body.amount ?? "").trim()), origin.coin.decimals);
  if (!amount) return bad("Enter an amount.");
  try {
    const quote = await relayQuote({
      user: body.refundTo,
      recipient: body.account,
      originChainId: chainId,
      destinationChainId: network.chainId,
      originCurrency: origin.coin.address,
      destinationCurrency: target.coin.address,
      amount,
      useDepositAddress: true,
      refundTo: body.refundTo,
    });
    if (!quote.depositAddress) return bad("Relay did not give a deposit address for this route.", 502);
    return Response.json({
      depositAddress: quote.depositAddress,
      requestId: quote.requestId,
      send: { amount: formatAmount(amount, origin.coin.decimals), symbol: origin.coin.symbol, chain: origin.chain.displayName },
      receive: { amount: formatAmount(quote.amountOut, target.coin.decimals), symbol: target.coin.symbol },
      seconds: quote.seconds,
    });
  } catch (error) {
    return bad(String((error as Error)?.message || "Relay has no route for this right now.").slice(0, 180), 502);
  }
}
