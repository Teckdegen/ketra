import { formatAmount, normalizeAmountInput, parseAmount } from "@/lib/amount";
import { resolveToken } from "@/lib/chain";
import { allow } from "@/lib/limit";
import { network } from "@/lib/network";
import { findRoute } from "@/lib/quote";
import { destination, relayBridgeOut, relayPlan } from "@/lib/relay-trade";
import { safeError } from "@/lib/server-chain";
import { prepareSpend } from "@/lib/spend-relay";
import type { PreparedSpend, SpendSummary } from "@/lib/spend";
import { WETH_ADDRESS } from "@/lib/tokens";

export const maxDuration = 60;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const routeNames = {
  v4: "Uniswap v4",
  v3: "Uniswap v3",
  v2: "Uniswap v2",
  curve: "Pons bonding curve",
  multi: "Multi-hop",
} as const;

type Body = {
  account?: string;
  kind?: string;
  token?: string;
  to?: string;
  amount?: string;
  pay?: string;
  receive?: string;
  chain?: string;
  currency?: string;
};

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

/** What the account's 0.5% DeFi fee comes to on `amount`. */
function defiFee(amount: bigint) {
  return (amount * 50n) / 10000n;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!body?.account || !ADDRESS.test(body.account)) return bad("This wallet has no account yet.");
  if (!allow("prepare", request, 60, 60 * 1000)) return bad("Too many requests. Wait a moment.", 429);
  const amountText = normalizeAmountInput((body.amount ?? "").trim());

  let plan: Record<string, unknown>;
  let summary: SpendSummary;

  try {
    if (body.kind === "send") {
      const token = await resolveToken(body.token ?? "");
      if (!token) return bad("Pick a token to send.");
      if (!body.to || !ADDRESS.test(body.to)) return bad("Enter a valid address.");
      const amount = parseAmount(amountText, token.decimals);
      if (!amount) return bad("Enter an amount.");
      const fee = amount / 1000n;
      plan = { kind: "send", token: token.address ?? "ETH", to: body.to, amount: amount.toString() };
      summary = {
        kind: "send",
        title: "Send",
        pay: { symbol: token.symbol, logo: token.logo, amount: formatAmount(amount, token.decimals) },
        to: { label: "Recipient", address: body.to },
        fee: { amount: formatAmount(fee, token.decimals), symbol: token.symbol, rate: "0.1%" },
      };
    } else if (body.kind === "swap") {
      const [pay, receive] = await Promise.all([resolveToken(body.pay ?? ""), resolveToken(body.receive ?? "")]);
      if (!pay || !receive || pay.id === receive.id) return bad("Pick two different tokens.");
      const amount = parseAmount(amountText, pay.decimals);
      if (!amount) return bad("Enter an amount.");
      const route = await findRoute(pay, receive, amount, body.account);
      if (!route) return bad("There is no route for this swap right now.");
      if (route === "wrap") {
        const wrap = pay.id === "ETH";
        const shown = formatAmount(amount, pay.decimals);
        plan = { kind: wrap ? "wrap" : "unwrap", amount: amount.toString() };
        summary = {
          kind: "swap",
          title: wrap ? "Wrap" : "Unwrap",
          pay: { symbol: pay.symbol, logo: pay.logo, amount: shown },
          receive: { symbol: receive.symbol, logo: receive.logo, amount: shown, minimum: shown },
          to: { label: "Route", address: undefined },
          fee: { amount: "0", symbol: pay.symbol, rate: "Free" },
          route: wrap ? "WHYPE contract · 1 HYPE = 1 WHYPE" : "WHYPE contract · 1 WHYPE = 1 HYPE",
        };
      } else {
        const minimum = (route.amountOut * 99n) / 100n;
        const legPlan = (leg: typeof route, legPayEth: boolean, legReceiveEth: boolean, amountIn: bigint, amountOutMin: bigint) =>
          leg.version === "curve"
            ? {
                kind: "curve",
                side: leg.side,
                curve: leg.curve,
                tokenIn: leg.tokenIn,
                tokenOut: leg.tokenOut,
                amountIn: amountIn.toString(),
                amountOutMin: amountOutMin.toString(),
              }
            : {
                kind: "swap",
                version: leg.version,
                tokenIn: leg.tokenIn,
                tokenOut: leg.tokenOut,
                amountIn: amountIn.toString(),
                amountOutMin: amountOutMin.toString(),
                fee: leg.fee,
                tick: leg.tick,
                hooks: leg.hooks,
                path: leg.path,
                payEth: legPayEth,
                receiveEth: legReceiveEth,
              };

        if (route.version === "multi" && route.hops && route.hops.length >= 2) {
          const hops = route.hops;
          plan = {
            kind: "multi",
            amountOutMin: minimum.toString(),
            hops: hops.map((leg, index) => {
              const next = hops[index + 1];
              // Later hops spend the prior hop's min-out cushion so slippage on hop 1 cannot strand hop 2.
              const amountIn = index === 0 ? amount : (hops[index - 1]!.amountOut * 99n) / 100n;
              const amountOutMin = index < hops.length - 1 ? (leg.amountOut * 99n) / 100n : minimum;
              const payEth = index === 0 && pay.id === "ETH" && leg.tokenIn.toLowerCase() === WETH_ADDRESS.toLowerCase();
              // Only the last hop may unwrap into the user's ETH balance; bridges use unwrapForNext once.
              const receiveEth =
                index === hops.length - 1 &&
                receive.id === "ETH" &&
                leg.tokenOut.toLowerCase() === WETH_ADDRESS.toLowerCase();
              return {
                ...legPlan(leg, payEth, receiveEth, amountIn, amountOutMin),
                unwrapForNext: Boolean(
                  next &&
                    next.tokenIn === "0x0000000000000000000000000000000000000000" &&
                    leg.tokenOut.toLowerCase() === WETH_ADDRESS.toLowerCase(),
                ),
                wrapForNext: Boolean(
                  next &&
                    next.tokenIn.toLowerCase() === WETH_ADDRESS.toLowerCase() &&
                    leg.tokenOut === "0x0000000000000000000000000000000000000000",
                ),
              };
            }),
          };
        } else {
          plan = legPlan(
            route,
            pay.id === "ETH" && route.tokenIn.toLowerCase() === WETH_ADDRESS.toLowerCase(),
            receive.id === "ETH" && route.tokenOut.toLowerCase() === WETH_ADDRESS.toLowerCase(),
            amount,
            minimum,
          );
        }
        summary = {
          kind: "swap",
          title: "Swap",
          pay: { symbol: pay.symbol, logo: pay.logo, amount: formatAmount(amount, pay.decimals) },
          receive: {
            symbol: receive.symbol,
            logo: receive.logo,
            amount: formatAmount(route.amountOut, receive.decimals),
            minimum: formatAmount(minimum, receive.decimals),
          },
          to: { label: "Route", address: undefined },
          fee: { amount: formatAmount(route.charged, pay.decimals), symbol: pay.symbol, rate: "0.5%" },
          route:
            route.version === "multi"
              ? `${routeNames.multi} · ${pay.symbol} → bridge → ${receive.symbol} · 1% max slippage`
              : `${routeNames[route.version]} · 1% max slippage`,
        };
      }
    } else if (body.kind === "bridge") {
      const token = await resolveToken(body.token ?? "");
      if (!token) return bad("Pick a token to bridge.");
      if (!body.to || !ADDRESS.test(body.to)) return bad("Enter the address that receives it on the other chain.");
      const chainId = Number(body.chain);
      if (!Number.isInteger(chainId) || chainId === network.chainId) return bad("Pick another chain.");
      const target = await destination(chainId, body.currency ?? "");
      if (!target) return bad("Relay does not bridge that token to that chain.");
      const amount = parseAmount(amountText, token.decimals);
      if (!amount) return bad("Enter an amount.");
      const quote = await relayBridgeOut({ account: body.account, token, amount, chainId, currency: target.coin.address, to: body.to });
      plan = relayPlan(quote, token, amount);
      const label = `${target.coin.symbol} on ${target.chain.displayName}`;
      summary = {
        kind: "bridge",
        title: "Bridge",
        pay: { symbol: token.symbol, logo: token.logo, amount: formatAmount(amount, token.decimals) },
        receive: {
          symbol: label,
          logo: target.coin.logo ?? "",
          amount: formatAmount(quote.amountOut, target.coin.decimals),
          minimum: formatAmount(quote.minimumOut, target.coin.decimals),
        },
        to: { label: "Recipient", address: body.to },
        fee: { amount: formatAmount(defiFee(amount), token.decimals), symbol: token.symbol, rate: "0.5%" },
        route: `Relay · ${network.name} → ${target.chain.displayName}`,
      };
    } else {
      return bad("This action is not supported.");
    }
  } catch (error) {
    return bad(safeError(error, "Relay has no route for this right now."), 502);
  }

  try {
    const prepared = await prepareSpend(body.account, plan);
    return Response.json({ ...prepared, summary } satisfies PreparedSpend);
  } catch (error) {
    return bad(safeError(error, "This could not be prepared."), 502);
  }
}
