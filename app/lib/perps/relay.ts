/**
 * Funding through Relay (relay.link): the trader's own wallet pays on another chain, and Relay bridges and swaps it
 * into USDC in the trader's Hyperliquid perps account (Relay's "chain" 1337). Ketra only fetches the quote; the
 * trader's wallet signs and sends every transaction, and the recipient is always the trader's own linked wallet.
 */
const API = process.env.RELAY_API || "https://api.relay.link";
export const HYPERLIQUID_CHAIN = 1337;
const HYPERLIQUID_USDC = "0x00000000000000000000000000000000";
const USDC_DECIMALS = 8; // Hyperliquid perps USDC on Relay

/** Chains people usually hold funds on, in this order. HyperEVM pays in HYPE, which Relay swaps to USDC. */
const CHAINS = [8453, 42161, 1, 999, 10, 56, 137];

export type FundToken = { symbol: string; address: string; decimals: number };
export type FundChain = { id: number; name: string; icon: string | null; tokens: FundToken[] };

let chainCache: { at: number; value: FundChain[] } | null = null;

export async function fundChains(): Promise<FundChain[]> {
  if (chainCache && Date.now() - chainCache.at < 10 * 60_000) return chainCache.value;
  const response = await fetch(`${API}/chains`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Relay did not answer.");
  const body = (await response.json()) as {
    chains?: {
      id: number;
      displayName: string;
      iconUrl?: string;
      disabled?: boolean;
      currency?: { symbol: string; address: string; decimals: number };
      erc20Currencies?: { symbol: string; address: string; decimals: number }[];
    }[];
  };
  const byId = new Map((body.chains ?? []).filter((chain) => !chain.disabled).map((chain) => [chain.id, chain]));
  const value = CHAINS.flatMap((id) => {
    const chain = byId.get(id);
    if (!chain) return [];
    const tokens: FundToken[] = [];
    if (chain.currency) tokens.push({ symbol: chain.currency.symbol, address: chain.currency.address, decimals: chain.currency.decimals });
    const usdc = (chain.erc20Currencies ?? []).find((token) => token.symbol === "USDC");
    if (usdc) tokens.push({ symbol: "USDC", address: usdc.address, decimals: usdc.decimals });
    return tokens.length ? [{ id, name: chain.displayName, icon: chain.iconUrl ?? null, tokens }] : [];
  });
  chainCache = { at: Date.now(), value };
  return value;
}

export type FundTx = { chainId: number; to: string; data: string; value: string };

export type FundQuote = {
  requestId: string | null;
  txs: FundTx[];
  pay: { amount: string; symbol: string };
  receive: string;
  feesUsd: number;
  seconds: number | null;
};

/** Quote exactly `usdc` landing in `owner`'s Hyperliquid account, paid from `token` on `chainId` by `owner`. */
export async function fundQuote(input: { owner: string; chainId: number; token: string; usdc: number }): Promise<FundQuote> {
  const response = await fetch(`${API}/quote/v2`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      user: input.owner,
      recipient: input.owner,
      originChainId: input.chainId,
      destinationChainId: HYPERLIQUID_CHAIN,
      originCurrency: input.token,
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
      if (Number(tx.chainId) !== input.chainId) throw new Error("Relay returned a step on another chain.");
      txs.push({ chainId: input.chainId, to: tx.to, data: tx.data || "0x", value: tx.value || "0" });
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
