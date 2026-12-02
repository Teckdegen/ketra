"use client";

import { useState } from "react";
import type { AccountView } from "@/lib/perps/client";
import { walletProvider } from "@/lib/perps/connect";
import { theme, usd } from "./format";

/**
 * Funding with USDC, straight into Hyperliquid. The trader's own wallet sends Circle's USDC on HyperEVM to Circle's
 * CoreDepositWallet, which credits the same address's perps balance on HyperCore. No bridge, no swap, no third party:
 * just an approval and a deposit, both on HyperEVM, paid for with a little HYPE gas. Drade never touches the funds.
 *
 * Addresses from Circle's docs (developers.circle.com/cctp), checked on-chain:
 * - USDC on HyperEVM: 0xb883…630f
 * - CoreDepositWallet: 0x6B9E…0A24 (`deposit(uint256 amount, uint32 destinationDex)`, 0 = perps)
 * Never send USDC to the CoreDepositWallet with a plain transfer: only `deposit` credits HyperCore.
 */
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const CORE_DEPOSIT_WALLET = "0x6B9E773128f453f5c2C60935Ee2DE2CBc5390A24";
const PERPS_DEX = 0;
const USDC_UNITS = 1_000_000;
const MINIMUM = 5;

/** HyperEVM, so a wallet that has never used it can add it in one prompt. */
const HYPER_EVM = {
  chainId: "0x3e7",
  chainName: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: ["https://rpc.hyperliquid.xyz/evm"],
  blockExplorerUrls: ["https://hyperevmscan.io"],
};

type Provider = NonNullable<ReturnType<typeof walletProvider>>;
type Phase = "idle" | "approving" | "depositing" | "landing" | "done";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const word = (value: string | bigint | number) => BigInt(value).toString(16).padStart(64, "0");
const addressWord = (address: string) => address.slice(2).toLowerCase().padStart(64, "0");

async function call(provider: Provider, to: string, data: string) {
  return BigInt(String(await provider.request({ method: "eth_call", params: [{ to, data }, "latest"] })) || "0x0");
}

async function send(provider: Provider, from: string, to: string, data: string) {
  const hash = String(await provider.request({ method: "eth_sendTransaction", params: [{ from, to, data, value: "0x0" }] }));
  for (let i = 0; i < 120; i++) {
    const receipt = (await provider.request({ method: "eth_getTransactionReceipt", params: [hash] })) as { status?: string } | null;
    if (receipt?.status === "0x1") return;
    if (receipt?.status === "0x0") throw new Error("The transaction failed on HyperEVM.");
    await wait(1500);
  }
  throw new Error("HyperEVM is slow to confirm. Check your wallet, then try again.");
}

/**
 * Fund with USDC on HyperEVM. `need` prefills the amount; `onFunded` runs once it lands (e.g. to open the position).
 */
export function FundSheet({
  account,
  need,
  purpose,
  onClose,
  onFunded,
}: {
  account: AccountView;
  need?: number;
  purpose?: string;
  onClose: () => void;
  onFunded: () => void;
}) {
  const [usdc, setUsdc] = useState(need ? String(Math.max(MINIMUM, Math.ceil(need * 100) / 100)) : "50");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");

  const amount = Number(usdc) || 0;

  async function run() {
    const provider = walletProvider();
    const owner = account.owner;
    if (!provider || !owner) {
      setError("No browser wallet found.");
      return;
    }
    setError("");
    try {
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      if (String(accounts?.[0] ?? "").toLowerCase() !== owner) {
        throw new Error(`Switch your wallet to ${owner.slice(0, 6)}…${owner.slice(-4)}.`);
      }
      try {
        await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HYPER_EVM.chainId }] });
      } catch (failure) {
        if ((failure as { code?: number })?.code !== 4902) throw failure;
        await provider.request({ method: "wallet_addEthereumChain", params: [HYPER_EVM] });
      }

      // Check the wallet can pay before asking it to sign anything.
      const units = BigInt(Math.round(amount * USDC_UNITS));
      const balance = await call(provider, USDC, `0x70a08231${addressWord(owner)}`);
      if (balance < units) throw new Error(`Your wallet has ${(Number(balance) / USDC_UNITS).toFixed(2)} USDC on HyperEVM. You need ${amount.toFixed(2)}.`);
      const gas = BigInt(String(await provider.request({ method: "eth_getBalance", params: [owner, "latest"] })));
      if (gas === BigInt(0)) throw new Error("Your wallet needs a little HYPE on HyperEVM to pay gas.");

      const before = account.collateral;
      const allowance = await call(provider, USDC, `0xdd62ed3e${addressWord(owner)}${addressWord(CORE_DEPOSIT_WALLET)}`);
      if (allowance < units) {
        setPhase("approving");
        // approve(CoreDepositWallet, amount): exactly this deposit, never an unlimited allowance.
        await send(provider, owner, USDC, `0x095ea7b3${addressWord(CORE_DEPOSIT_WALLET)}${word(units)}`);
      }
      setPhase("depositing");
      // deposit(amount, 0): credits this same address's perps balance on Hyperliquid.
      await send(provider, owner, CORE_DEPOSIT_WALLET, `0x2b2dfd2c${word(units)}${word(PERPS_DEX)}`);

      setPhase("landing");
      for (let i = 0; i < 60; i++) {
        const latest = (await (await fetch(`/api/perps/account?trader=${account.trader}`, { cache: "no-store" })).json()) as AccountView;
        if (latest.collateral >= before + amount * 0.99) break;
        await wait(1500);
      }
      setPhase("done");
      onFunded();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "The deposit did not go through.";
      setError(/rejected|denied|4001/i.test(message) ? "Declined in your wallet." : message);
      setPhase("idle");
    }
  }

  const busy = phase !== "idle" && phase !== "done";
  const steps: [Phase, string][] = [
    ["approving", "Approve USDC"],
    ["depositing", "Deposit to Hyperliquid"],
    ["landing", "USDC lands as margin"],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-label="Fund with USDC"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[420px] rounded-t-3xl border p-5 sm:rounded-3xl"
        style={{ background: theme.panel, borderColor: theme.line, color: theme.text }}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[16px] font-semibold">Fund with USDC</p>
            <p className="mt-0.5 text-[12px]" style={{ color: theme.muted }}>
              {purpose ?? "Send USDC on HyperEVM. It lands as margin on Hyperliquid."}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40" style={{ background: theme.raised }}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <label className="mt-4 block rounded-xl px-3 py-2.5" style={{ background: theme.raised }}>
          <span className="text-[11px]" style={{ color: theme.muted }}>USDC to deposit</span>
          <input
            value={usdc}
            disabled={busy}
            onChange={(event) => setUsdc(event.target.value.replace(/[^0-9.]/g, ""))}
            inputMode="decimal"
            className="mt-0.5 w-full bg-transparent text-[22px] font-semibold tabular-nums outline-none"
            style={{ color: theme.text }}
          />
        </label>

        <div className="mt-3 space-y-1.5 text-[13px] tabular-nums">
          <div className="flex justify-between">
            <span style={{ color: theme.muted }}>Route</span>
            <span>USDC on HyperEVM → Hyperliquid</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: theme.muted }}>Fee</span>
            <span>None · gas in HYPE</span>
          </div>
        </div>

        {busy || phase === "done" ? (
          <ol className="mt-4 space-y-2 text-[13px]">
            {steps.map(([value, label], index) => {
              const order = ["approving", "depositing", "landing", "done"];
              const state = order.indexOf(phase) > index ? "done" : phase === value ? "now" : "next";
              return (
                <li key={value} className="flex items-center gap-2" style={{ color: state === "next" ? theme.muted : theme.text }}>
                  <span className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: state === "done" ? theme.up : theme.raised, color: state === "done" ? theme.onSide : theme.text }}>
                    {state === "done" ? "✓" : index + 1}
                  </span>
                  {label}
                  {state === "now" ? <span style={{ color: theme.muted }}>…</span> : null}
                </li>
              );
            })}
          </ol>
        ) : null}

        {error ? <p className="mt-3 text-[13px]" style={{ color: theme.down }}>{error}</p> : null}

        <button
          type="button"
          onClick={run}
          disabled={busy || amount < MINIMUM}
          className="mt-4 h-12 w-full rounded-xl text-[15px] font-semibold disabled:opacity-40"
          style={{ background: theme.accent, color: theme.accentText }}
        >
          {phase === "approving"
            ? "Approve in your wallet"
            : phase === "depositing"
              ? "Confirm the deposit"
              : phase === "landing"
                ? "Waiting for Hyperliquid"
                : amount < MINIMUM
                  ? `Minimum $${MINIMUM}`
                  : `Fund ${usd(amount)} with USDC`}
        </button>
      </div>
    </div>
  );
}
