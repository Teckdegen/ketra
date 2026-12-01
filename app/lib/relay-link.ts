import { AbiCoder, getAddress } from "ethers";
import { network } from "./network";

/** Relay (relay.link) bridge and swap API. Swaps on Elysium and bridges in or out all quote here. */
const API = process.env.RELAY_API || "https://api.relay.link";
export const NATIVE = "0x0000000000000000000000000000000000000000";
const DEFI_FEE_BPS = 50n;

const coder = AbiCoder.defaultAbiCoder();
const APPROVE = "0x095ea7b3";

export type RelayCurrency = { symbol: string; name: string; address: string; decimals: number; logo?: string };
export type RelayChain = { id: number; name: string; displayName: string; icon: string | null; currencies: RelayCurrency[] };

type RawCurrency = {
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  supportsBridging?: boolean;
  metadata?: { logoURI?: string };
};
type RawChain = {
  id: number;
  name: string;
  displayName: string;
  iconUrl?: string;
  vmType?: string;
  disabled?: boolean;
  depositEnabled?: boolean;
  currency?: RawCurrency;
  erc20Currencies?: RawCurrency[];
};

let chainsCache: { at: number; chains: RelayChain[] } | null = null;

/** EVM chains Relay can bridge to or from, with the currencies it bridges on each. */
export async function relayChains(): Promise<RelayChain[]> {
  if (chainsCache && Date.now() - chainsCache.at < 10 * 60 * 1000) return chainsCache.chains;
  const response = await fetch(`${API}/chains`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Relay did not answer. Try again.");
  const body = (await response.json()) as { chains?: RawChain[] };
  const chains: RelayChain[] = [];
  for (const chain of body.chains ?? []) {
    if (chain.vmType !== "evm" || chain.disabled || !chain.depositEnabled) continue;
    // A chain's gas token always quotes (Relay swaps into or out of it), even where Relay flags it as not bridgeable.
    const native = chain.currency ? [{ ...chain.currency, supportsBridging: true }] : [];
    const currencies = [...native, ...(chain.erc20Currencies ?? [])]
      .filter((item): item is RawCurrency => Boolean(item && item.supportsBridging !== false))
      .map((item) => ({
        symbol: item.symbol,
        name: item.name,
        address: item.address,
        decimals: item.decimals,
        logo: item.metadata?.logoURI,
      }));
    if (!currencies.length) continue;
    chains.push({ id: chain.id, name: chain.name, displayName: chain.displayName, icon: chain.iconUrl ?? null, currencies });
  }
  chains.sort((a, b) => (a.id === network.chainId ? -1 : b.id === network.chainId ? 1 : a.displayName.localeCompare(b.displayName)));
  chainsCache = { at: Date.now(), chains };
  return chains;
}

export type RelayCall = { to: string; value: bigint; data: string };

export type RelayQuote = {
  calls: RelayCall[];
  amountIn: bigint;
  amountOut: bigint;
  minimumOut: bigint;
  currencyOut: { symbol: string; decimals: number };
  requestId: string | null;
  depositAddress: string | null;
  seconds: number | null;
};

type QuoteInput = {
  user: string;
  recipient: string;
  originChainId: number;
  destinationChainId: number;
  originCurrency: string;
  destinationCurrency: string;
  amount: bigint;
  useDepositAddress?: boolean;
  refundTo?: string;
};

type RawQuote = {
  message?: string;
  steps?: {
    id: string;
    kind: string;
    requestId?: string;
    depositAddress?: string;
    items?: { data?: { to?: string; value?: string; data?: string; chainId?: number } }[];
  }[];
  details?: {
    currencyOut?: { amount?: string; minimumAmount?: string; currency?: { symbol?: string; decimals?: number } };
    timeEstimate?: number;
  };
};

export async function relayQuote(input: QuoteInput): Promise<RelayQuote> {
  const response = await fetch(`${API}/quote/v2`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      user: input.user,
      recipient: input.recipient,
      originChainId: input.originChainId,
      destinationChainId: input.destinationChainId,
      originCurrency: input.originCurrency,
      destinationCurrency: input.destinationCurrency,
      amount: input.amount.toString(),
      tradeType: "EXACT_INPUT",
      ...(input.useDepositAddress ? { useDepositAddress: true, refundTo: input.refundTo } : {}),
    }),
  });
  const body = (await response.json().catch(() => ({}))) as RawQuote;
  if (!response.ok || !body.steps) throw new Error(String(body.message || "Relay has no route for this right now.").slice(0, 180));

  const calls: RelayCall[] = [];
  let requestId: string | null = null;
  let depositAddress: string | null = null;
  for (const step of body.steps) {
    if (step.kind !== "transaction") throw new Error("This Relay route needs a signature the account cannot give.");
    requestId ??= step.requestId ?? null;
    depositAddress ??= step.depositAddress ?? null;
    for (const item of step.items ?? []) {
      const tx = item.data;
      if (!tx?.to) continue;
      if (Number(tx.chainId) !== input.originChainId) throw new Error("Relay returned a step on another chain.");
      calls.push({ to: getAddress(tx.to), value: BigInt(tx.value || "0"), data: tx.data || "0x" });
    }
  }
  const out = body.details?.currencyOut;
  return {
    calls,
    amountIn: input.amount,
    amountOut: BigInt(out?.amount || "0"),
    minimumOut: BigInt(out?.minimumAmount || out?.amount || "0"),
    currencyOut: { symbol: out?.currency?.symbol || "", decimals: Number(out?.currency?.decimals ?? 18) },
    requestId,
    depositAddress,
    seconds: body.details?.timeEstimate ?? null,
  };
}

/**
 * KetraAccount takes its 0.5% DeFi fee on top of a generic call: from the HYPE value before the call, or from the
 * token balance left after it. So the amount Relay quotes is what is left once that fee is set aside, and the whole
 * spend, fee included, stays within what the user typed.
 */
export function relayableAmount(amount: bigint, native: boolean) {
  if (native) return amount - (amount * DEFI_FEE_BPS) / 10000n;
  return (amount * 10000n) / (10000n + DEFI_FEE_BPS);
}

export type RelayPlanCall = { to: string; value: string; data: string };

/** Quote calls as plan entries. Approvals become the account's own approve action, cleared at the end of the batch. */
export function relayPlanCalls(quote: RelayQuote, native: boolean, amount: bigint): RelayPlanCall[] {
  return quote.calls.map((call) => {
    // The account forwards value minus its fee, so the call carries the full amount the user typed.
    const value = native && call.value > 0n ? amount : call.value;
    return { to: call.to, value: value.toString(), data: call.data };
  });
}

export function decodeApprove(data: string): { spender: string; amount: bigint } | null {
  if (!data.toLowerCase().startsWith(APPROVE)) return null;
  const [spender, amount] = coder.decode(["address", "uint256"], `0x${data.slice(10)}`);
  return { spender: getAddress(String(spender)), amount: BigInt(amount) };
}

export type RelayStatus = { status: string; inTxHashes: string[]; outTxHashes: string[] };

export async function relayStatus(requestId: string): Promise<RelayStatus> {
  const response = await fetch(`${API}/intents/status/v3?requestId=${encodeURIComponent(requestId)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const body = (await response.json().catch(() => ({}))) as { status?: string; inTxHashes?: string[]; txHashes?: string[] };
  return { status: body.status || "unknown", inTxHashes: body.inTxHashes ?? [], outTxHashes: body.txHashes ?? [] };
}
