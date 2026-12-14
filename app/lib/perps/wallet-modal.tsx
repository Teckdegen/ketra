"use client";

import { useCallback, useEffect, useState } from "react";
import { createAppKit } from "@reown/appkit/react";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import { base } from "@reown/appkit/networks";

type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, listener: (value: unknown) => void) => void;
  removeListener?: (event: string, listener: (value: unknown) => void) => void;
};

function injectedProvider(): Eip1193 | null {
  const injected = (globalThis as { ethereum?: Eip1193 }).ethereum;
  return injected && typeof injected.request === "function" ? injected : null;
}

/** Set when the user disconnects the browser wallet, so it does not reconnect itself on the next visit. */
const SIGNED_OUT = "drade-wallet-signed-out";

/**
 * Web3Modal (Reown AppKit) picks the user's wallet: browser extensions, WalletConnect QR, mobile wallets.
 * It needs a Reown project id; without one the app falls back to the injected browser wallet.
 * Drade is a demo: the wallet only names the demo account. Drade never asks it to sign or send anything.
 */
const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "";
export const modalEnabled = projectId.length > 0;

// Created on the client only. The hooks below talk to this instance from effects, so server rendering never needs it.
const modal =
  modalEnabled && typeof window !== "undefined"
    ? createAppKit({
        adapters: [new EthersAdapter()],
        networks: [base],
        defaultNetwork: base,
        projectId,
        metadata: {
          name: "Drade",
          description: "Perps on every Clanker token",
          url: window.location.origin,
          icons: [`${window.location.origin}/icon.svg`],
        },
        themeMode: "dark",
        themeVariables: { "--w3m-accent": "#ffffff", "--w3m-border-radius-master": "2px" },
        features: { analytics: false, email: false, socials: false, swaps: false, onramp: false },
      })
    : null;

export type WalletState = {
  /** The connected wallet address, lowercase, or null. */
  address: string | null;
  /** Open the wallet picker. */
  open: () => Promise<void>;
  disconnect: () => Promise<void>;
};

function useModalWallet(): WalletState {
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    if (!modal) return;
    const sync = () => {
      const current = modal.getIsConnectedState() ? modal.getAddress("eip155") : undefined;
      setAddress(current ? current.toLowerCase() : null);
    };
    sync();
    const offAccount = modal.subscribeAccount(sync, "eip155");
    const offProviders = modal.subscribeProviders(sync);
    return () => {
      offAccount();
      offProviders();
    };
  }, []);

  return {
    address,
    open: useCallback(async () => {
      await modal?.open({ view: "Connect" });
    }, []),
    disconnect: useCallback(async () => {
      await modal?.disconnect();
    }, []),
  };
}

function useInjectedWallet(): WalletState {
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    const provider = injectedProvider();
    if (!provider) return;
    const update = (accounts: unknown) => {
      if (localStorage.getItem(SIGNED_OUT)) return;
      setAddress(Array.isArray(accounts) && accounts[0] ? String(accounts[0]).toLowerCase() : null);
    };
    provider.request({ method: "eth_accounts" }).then(update, () => {});
    provider.on?.("accountsChanged", update);
    return () => provider.removeListener?.("accountsChanged", update);
  }, []);

  return {
    address,
    open: useCallback(async () => {
      const provider = injectedProvider();
      if (!provider) throw new Error("No browser wallet found. Install MetaMask, Rabby or another EVM wallet.");
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      localStorage.removeItem(SIGNED_OUT);
      setAddress(accounts?.[0] ? accounts[0].toLowerCase() : null);
    }, []),
    disconnect: useCallback(async () => {
      localStorage.setItem(SIGNED_OUT, "1");
      setAddress(null);
    }, []),
  };
}

/** The user's normal wallet, picked with Web3Modal when it is configured. */
export const useWallet = modalEnabled ? useModalWallet : useInjectedWallet;
