"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { PortionButtons } from "../portion";
import { TokenPicker, TokenPill } from "../token-modal";
import { displayAmount, normalizeAmountInput, parseAmount } from "@/lib/amount";
import type { RelayChain } from "@/lib/relay-link";
import { playTransaction } from "@/lib/sound";
import { tokens, type Token } from "@/lib/tokens";
import { balanceOf, useWallet } from "@/lib/use-wallet";

const ELYSIUM = 99901;
const ADDRESS = /^0x[a-fA-F0-9]{40}$/;

type Deposit = {
  depositAddress: string;
  requestId: string | null;
  send: { amount: string; symbol: string; chain: string };
  receive: { amount: string; symbol: string };
  seconds: number | null;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="mt-3 block glass-field rounded-2xl px-4 py-3">
      <span className="text-[13px] text-[#8a8a8a]">{label}</span>
      {children}
    </label>
  );
}

const selectClass = "mt-1 w-full bg-transparent text-[15px] outline-none";
const inputClass = "mt-1 w-full bg-transparent text-[15px] outline-none placeholder:text-[#b0b0b0]";

function useChains() {
  const [chains, setChains] = useState<RelayChain[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/api/bridge/chains")
      .then((response) => response.json())
      .then((body: { chains?: RelayChain[]; error?: string }) => {
        if (!live) return;
        if (body.chains) setChains(body.chains);
        else setError(body.error || "Relay did not answer.");
      })
      .catch(() => live && setError("Relay did not answer."));
    return () => {
      live = false;
    };
  }, []);
  return { chains, error };
}

export default function Bridge() {
  const [tab, setTab] = useState<"in" | "out">("in");
  const { chains, error } = useChains();
  const others = useMemo(() => (chains ?? []).filter((chain) => chain.id !== ELYSIUM), [chains]);
  const home = useMemo(() => (chains ?? []).find((chain) => chain.id === ELYSIUM) ?? null, [chains]);

  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className="text-[2rem] font-medium tracking-[-0.03em]">Bridge</h1>
      <p className="mt-2 text-[15px] text-[#8a8a8a]">Move funds between Elysium and other chains with Relay.</p>

      <div className="mt-6 flex gap-2">
        {(["in", "out"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`rounded-full px-4 py-2 text-[14px] font-medium ${tab === value ? "bg-black text-white" : "glass-field"}`}
          >
            {value === "in" ? "Bridge in" : "Bridge out"}
          </button>
        ))}
      </div>

      {error ? <p className="mt-4 text-[13px] text-[#b4471c]">{error}</p> : null}
      {!chains && !error ? <p className="mt-6 text-[14px] text-[#8a8a8a]">Loading chains…</p> : null}
      {chains && tab === "in" ? <BridgeIn others={others} home={home} /> : null}
      {chains && tab === "out" ? <BridgeOut others={others} /> : null}
    </div>
  );
}

function BridgeIn({ others, home }: { others: RelayChain[]; home: RelayChain | null }) {
  const { data } = useWallet();
  const [chainId, setChainId] = useState<number>(others.find((chain) => chain.id === 8453)?.id ?? others[0]?.id ?? 0);
  const chain = others.find((item) => item.id === chainId) ?? null;
  const [currency, setCurrency] = useState("");
  const [receive, setReceive] = useState("");
  const [amount, setAmount] = useState("");
  const [refundTo, setRefundTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [deposit, setDeposit] = useState<Deposit | null>(null);
  const [status, setStatus] = useState("");
  const [copied, setCopied] = useState(false);

  const coins = chain?.currencies ?? [];
  const coin = coins.find((item) => item.address === currency) ?? coins[0] ?? null;
  const targets = home?.currencies ?? [];
  const target = targets.find((item) => item.address === receive) ?? targets[0] ?? null;
  const sized = coin ? (parseAmount(amount, coin.decimals) ?? 0n) > 0n : false;
  const refundOk = ADDRESS.test(refundTo.trim());

  useEffect(() => {
    if (!deposit?.requestId) return;
    let live = true;
    const tick = async () => {
      try {
        const body = (await (await fetch(`/api/bridge/status?id=${deposit.requestId}`)).json()) as { status?: string };
        if (live && body.status) setStatus(body.status);
      } catch {}
    };
    void tick();
    const timer = setInterval(tick, 8000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [deposit?.requestId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!data?.account || !coin || !target || !sized || !refundOk) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/bridge/deposit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          account: data.account,
          chain: String(chainId),
          currency: coin.address,
          receive: target.address,
          amount,
          refundTo: refundTo.trim(),
        }),
      });
      const body = (await response.json()) as Deposit & { error?: string };
      if (!response.ok || body.error) setMessage(body.error || "Relay has no route for this right now.");
      else {
        setDeposit(body);
        setStatus("waiting");
      }
    } catch {
      setMessage("Relay did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (deposit) {
    return (
      <div className="mt-6 glass rounded-[28px] p-4 sm:p-5">
        <p className="text-[16px] font-medium">Send exactly</p>
        <p className="mt-2 text-[2rem] font-medium tracking-[-0.04em]">
          {displayAmount(deposit.send.amount)} <span className="text-[#a3a3a3]">{deposit.send.symbol}</span>
        </p>
        <p className="mt-1 text-[14px] text-[#8a8a8a]">on {deposit.send.chain}, to this one-time address:</p>
        <div className="mt-3 glass-field flex items-center gap-3 rounded-2xl px-4 py-3">
          <span className="min-w-0 flex-1 break-all font-mono text-[14px]">{deposit.depositAddress}</span>
          <button
            type="button"
            className="shrink-0 glass-field rounded-lg px-3 py-2 text-[13px]"
            onClick={() => {
              void navigator.clipboard.writeText(deposit.depositAddress).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-4 text-[14px]">
          You get about {displayAmount(deposit.receive.amount)} {deposit.receive.symbol} on Elysium
          {deposit.seconds ? `, usually within ${Math.max(1, Math.round(deposit.seconds / 60))} min` : ""}.
        </p>
        <p className="mt-1 text-[13px] text-[#8a8a8a]">
          Only send {deposit.send.symbol} on {deposit.send.chain}. If the route fails, Relay refunds to {refundTo.slice(0, 6)}…{refundTo.slice(-4)}.
        </p>
        <p className="mt-4 text-[13px]">
          Status: <span className="font-medium">{status || "waiting"}</span>
        </p>
        <button type="button" onClick={() => setDeposit(null)} className="mt-4 w-full glass-item rounded-xl py-3.5 text-[15px]">
          New deposit
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 glass rounded-[28px] p-4 sm:p-5">
      <p className="text-[16px] font-medium">Bridge in to this wallet</p>
      <Field label="From chain">
        <select
          value={chainId}
          onChange={(event) => {
            setChainId(Number(event.target.value));
            setCurrency("");
          }}
          className={selectClass}
        >
          {others.map((item) => (
            <option key={item.id} value={item.id}>
              {item.displayName}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Send">
        <select value={coin?.address ?? ""} onChange={(event) => setCurrency(event.target.value)} className={selectClass}>
          {coins.map((item) => (
            <option key={item.address} value={item.address}>
              {item.symbol}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Amount">
        <input
          value={amount}
          onChange={(event) => setAmount(normalizeAmountInput(event.target.value))}
          inputMode="decimal"
          placeholder="0"
          className={inputClass}
        />
      </Field>
      <Field label="Receive on Elysium">
        <select value={target?.address ?? ""} onChange={(event) => setReceive(event.target.value)} className={selectClass}>
          {targets.map((item) => (
            <option key={item.address} value={item.address}>
              {item.symbol}
            </option>
          ))}
        </select>
      </Field>
      <Field label={`Your address on ${chain?.displayName ?? "that chain"} (for refunds)`}>
        <input value={refundTo} onChange={(event) => setRefundTo(event.target.value)} placeholder="0x…" spellCheck={false} className={inputClass} />
      </Field>
      {message ? <p className="mt-3 text-[13px] text-[#b4471c]">{message}</p> : null}
      <button
        type="submit"
        disabled={busy || !sized || !refundOk || !data?.account}
        className="mt-4 w-full glass-item rounded-xl py-3.5 text-[15px] text-[#9a9a9a] disabled:cursor-not-allowed enabled:bg-black enabled:text-white"
      >
        {!data?.account ? "No account yet" : !sized ? "Enter an amount" : !refundOk ? "Enter a refund address" : busy ? "Getting address" : "Get deposit address"}
      </button>
      {data?.account ? (
        <p className="mt-3 text-center text-[13px] text-[#8a8a8a]">
          Prefer your own wallet?{" "}
          <a
            className="underline underline-offset-4"
            href={`https://relay.link/bridge/elysium?toAddress=${data.account}`}
            target="_blank"
            rel="noreferrer"
          >
            Open Relay
          </a>{" "}
          with this account as the recipient.
        </p>
      ) : null}
    </form>
  );
}

function BridgeOut({ others }: { others: RelayChain[] }) {
  const router = useRouter();
  const { data } = useWallet();
  const [token, setToken] = useState<Token>(tokens[0]);
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState("");
  const [chainId, setChainId] = useState<number>(others.find((chain) => chain.id === 8453)?.id ?? others[0]?.id ?? 0);
  const chain = others.find((item) => item.id === chainId) ?? null;
  const [currency, setCurrency] = useState("");
  const [to, setTo] = useState("");

  const coins = chain?.currencies ?? [];
  const coin = coins.find((item) => item.address === currency) ?? coins.find((item) => item.symbol === token.symbol) ?? coins[0] ?? null;
  const balance = balanceOf(data, token);
  const raw = parseAmount(amount.trim(), token.decimals);
  const sized = raw != null && raw > 0n;
  const short = sized && balance != null && raw > (parseAmount(balance, token.decimals) ?? 0n);
  const recipient = ADDRESS.test(to.trim());
  const self = recipient && data?.account?.toLowerCase() === to.trim().toLowerCase();

  function review(event: React.FormEvent) {
    event.preventDefault();
    if (!coin || !sized || short || !recipient || self) return;
    playTransaction();
    const query = new URLSearchParams({
      kind: "bridge",
      token: token.id,
      amount: amount.trim(),
      chain: String(chainId),
      currency: coin.address,
      to: to.trim(),
    });
    router.push(`/sign?${query.toString()}`);
  }

  if (picking) {
    return (
      <div className="mt-6">
        <TokenPicker
          tokens={tokens}
          selected={token.id}
          heldOnly
          searchable={false}
          onClose={() => setPicking(false)}
          onSelect={(next) => {
            setToken(next);
            setPicking(false);
          }}
        />
      </div>
    );
  }

  return (
    <form onSubmit={review} className="mt-6 glass rounded-[28px] p-4 sm:p-5">
      <p className="text-[16px] font-medium">Bridge out of this wallet</p>
      <div className="mt-3 glass-field rounded-2xl px-4 py-4">
        <div className="flex items-end justify-between gap-3">
          <label className="min-w-0 flex-1">
            <span className="text-[13px] text-[#8a8a8a]">Amount</span>
            <input
              value={amount}
              onChange={(event) => setAmount(normalizeAmountInput(event.target.value))}
              inputMode="decimal"
              placeholder="0"
              className="mt-2 w-full bg-transparent text-[2.6rem] leading-none font-medium tracking-[-0.04em] outline-none placeholder:text-[#dedede]"
            />
          </label>
          <TokenPill token={token} onClick={() => setPicking(true)} />
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 text-[13px] text-[#8a8a8a]">
          <span className={short ? "text-[#b4471c]" : ""}>Balance {balance == null ? "…" : displayAmount(balance)}</span>
          <PortionButtons onAmount={setAmount} balance={balance} decimals={token.decimals} />
        </div>
      </div>
      <Field label="To chain">
        <select
          value={chainId}
          onChange={(event) => {
            setChainId(Number(event.target.value));
            setCurrency("");
          }}
          className={selectClass}
        >
          {others.map((item) => (
            <option key={item.id} value={item.id}>
              {item.displayName}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Receive">
        <select value={coin?.address ?? ""} onChange={(event) => setCurrency(event.target.value)} className={selectClass}>
          {coins.map((item) => (
            <option key={item.address} value={item.address}>
              {item.symbol}
            </option>
          ))}
        </select>
      </Field>
      <Field label={`Recipient on ${chain?.displayName ?? "that chain"}`}>
        <input value={to} onChange={(event) => setTo(event.target.value)} placeholder="Your address on that chain" spellCheck={false} className={inputClass} />
      </Field>
      <p className="mt-3 text-[13px] text-[#8a8a8a]">
        Use an address you control on {chain?.displayName ?? "that chain"}. This wallet&apos;s account only exists on Elysium.
      </p>
      <button
        type="submit"
        disabled={!sized || short || !recipient || self || !coin}
        className="mt-4 w-full glass-item rounded-xl py-3.5 text-[15px] text-[#9a9a9a] disabled:cursor-not-allowed enabled:bg-black enabled:text-white"
      >
        {!sized ? "Enter an amount" : short ? `Not enough ${token.symbol}` : !recipient ? "Enter a recipient" : self ? "Use your address on that chain" : "Review"}
      </button>
    </form>
  );
}
