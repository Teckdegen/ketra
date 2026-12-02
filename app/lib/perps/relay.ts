/**
 * Funding with HYPE: the trader's own wallet pays HYPE on HyperEVM, and Relay swaps it into USDC in the trader's
 * Hyperliquid perps account (Relay's "chain" 1337) in one transaction. Everything stays on Hyperliquid. Ketra only
 * fetches the quote; the trader's wallet signs and sends it, and the recipient is always the trader's linked wallet.
 */
const API = process.env.RELAY_API || "https://api.relay.link";
export const HYPERLIQUID_CHAIN = 1337;
const HYPERLIQUID_USDC = "0x00000000000000000000000000000000";
const USDC_DECIMALS = 8; // Hyperliquid perps USDC on Relay
export const HYPER_EVM = 999;
/** HYPE is HyperEVM's native coin. */
const HYPE = "0x0000000000000000000000000000000000000000";

export type FundTx = { chainId: number; to: string; data: string; value: string };

export type FundQuote = {
  requestId: string | null;
  txs: FundTx[];
  pay: { amount: string; symbol: string };
  receive: string;
  feesUsd: number;
  seconds: number | null;
};

/** Quote exactly `usdc` landing in `owner`'s Hyperliquid account, paid in HYPE on HyperEVM by `owner`. */
export async function fundQuote(input: { owner: string; usdc: number }): Promise<FundQuote> {
  const response = await fetch(`${API}/quote/v2`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      user: input.owner,
      recipient: input.owner,
      originChainId: HYPER_EVM,
      destinationChainId: HYPERLIQUID_CHAIN,
      originCurrency: HYPE,
      destinationCurrency: HYPERLIQUID_USDC,
      amount: String(Math.ceil(input.usdc * 10 ** USDC_DECIMALS)),
      tradeType: "EXACT_OUTPUT",
    }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    message?: string;
    steps?: { kind: string; requestId?: string; items?: { data?: { to?: string; data?: string; value?: string; chainId?: number } }[] }[];
    fees?: Record<string, { amountUsd?: string } | undefined>;
    details?: {
      currencyIn?: { amountFormatted?: string; currency?: { symbol?: string } };
      currencyOut?: { amountFormatted?: string };
      timeEstimate?: number;
    };
  };
  if (!response.ok || !body.steps) throw new Error(String(body.message || "Relay has no route for this right now.").slice(0, 200));
  const txs: FundTx[] = [];
  let requestId: string | null = null;
  for (const step of body.steps) {
    if (step.kind !== "transaction") throw new Error("This Relay route needs a signature step Ketra does not support.");
    requestId ??= step.requestId ?? null;
    for (const item of step.items ?? []) {
      const tx = item.data;
      if (!tx?.to) continue;
      if (Number(tx.chainId) !== HYPER_EVM) throw new Error("Relay returned a step off HyperEVM.");
      txs.push({ chainId: HYPER_EVM, to: tx.to, data: tx.data || "0x", value: tx.value || "0" });
    }
  }
  const feesUsd = ["gas", "relayer"].reduce((sum, key) => sum + (Number(body.fees?.[key]?.amountUsd) || 0), 0);
  return {
    requestId,
    txs,
    pay: { amount: body.details?.currencyIn?.amountFormatted ?? "?", symbol: body.details?.currencyIn?.currency?.symbol ?? "" },
    receive: body.details?.currencyOut?.amountFormatted ?? String(input.usdc),
    feesUsd,
    seconds: body.details?.timeEstimate ?? null,
  };
}

export async function fundStatus(requestId: string) {
  const response = await fetch(`${API}/intents/status/v3?requestId=${encodeURIComponent(requestId)}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  const body = (await response.json().catch(() => ({}))) as { status?: string };
  return { status: body.status ?? "unknown" };
}
