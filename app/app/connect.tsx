"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { connectWallet, walletProvider, type Step } from "@/lib/perps/connect";
import { BrandMark } from "./icons";

const steps: Record<Step, string> = {
  connect: "Connecting your wallet",
  derive: "Sign once to create your quantum key",
  link: "Sign once more to link your wallet as relayer",
  register: "Registering your ML-DSA-44 key",
};

/** Onboarding: connect a normal wallet; the quantum key comes from one signature. No password, no seed phrase. */
export function Connect() {
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState("");
  const [hasWallet, setHasWallet] = useState<boolean | null>(null);
  const [mode, setMode] = useState<"light" | "dark">("dark");

  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("ketra-perps-mode");
    } catch {}
    queueMicrotask(() => {
      setHasWallet(Boolean(walletProvider()));
      setMode(saved === "light" || saved === "dark" ? saved : query.matches ? "dark" : "light");
    });
  }, []);

  async function connect() {
    setError("");
    try {
      await connectWallet(setStep);
      router.replace("/");
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Could not connect.";
      setError(/rejected|denied|4001/i.test(message) ? "The signature was declined in your wallet." : message);
      setStep(null);
    }
  }

  return (
    <div data-mode={mode} className="trade-root flex min-h-screen items-center justify-center px-4" style={{ background: "var(--tr-page)", color: "var(--tr-text)" }}>
      <div className="w-full max-w-[420px] rounded-2xl border p-8" style={{ background: "var(--tr-panel)", borderColor: "var(--tr-line)" }}>
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10 rounded-xl" />
          <span className="text-[20px] font-bold tracking-[-0.04em] italic">KETRA</span>
        </div>
        <h1 className="mt-8 text-[1.6rem] leading-tight font-medium tracking-[-0.03em]">Quantum perps on Hyperliquid</h1>
        <p className="mt-2 text-[14px] leading-6" style={{ color: "var(--tr-muted)" }}>
          Connect your wallet and sign once. Ketra turns that signature into your ML-DSA-44 key on this device, and every order you place is
          signed with it. No password and no seed phrase: sign again with the same wallet to get the same key back.
        </p>

        <button
          type="button"
          onClick={connect}
          disabled={Boolean(step) || hasWallet === false}
          className="mt-8 h-12 w-full rounded-xl text-[15px] font-semibold disabled:opacity-50"
          style={{ background: "var(--tr-accent)", color: "var(--tr-accent-text)" }}
        >
          {step ? steps[step] : "Connect Wallet"}
        </button>

        {hasWallet === false ? (
          <p className="mt-4 text-[13px]" style={{ color: "var(--tr-muted)" }}>
            No browser wallet found. Install MetaMask, Rabby or another EVM wallet, then reload.
          </p>
        ) : null}
        {error ? <p className="mt-4 text-[13px]" style={{ color: "var(--tr-down)" }}>{error}</p> : null}

        <ol className="mt-8 space-y-2 text-[13px]" style={{ color: "var(--tr-muted)" }}>
          <li>1. Your wallet signs a fixed message. That signature stays in this browser and becomes your quantum key.</li>
          <li>2. It signs a second message linking it to that key as your relayer.</li>
          <li>3. Deposit USDC on Hyperliquid, then approve Ketra&apos;s trading agent once. It can trade but never withdraw.</li>
        </ol>
      </div>
    </div>
  );
}
