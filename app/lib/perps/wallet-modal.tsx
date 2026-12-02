"use client";

import { useCallback, useEffect, useState } from "react";
import { createAppKit } from "@reown/appkit/react";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import { hyperEvm } from "@reown/appkit/networks";
import { injectedProvider, setWalletProvider, type Eip1193 } from "./connect";

/**
 * Web3Modal (Reown AppKit) picks the user's wallet: browser extensions, WalletConnect QR, mobile wallets.
 * It needs a Reown project id; without one the app falls back to the injected browser wallet.
 */
const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "";
export const modalEnabled = projectId.length > 0;

// Created on the client only. The hooks below talk to this instance from effects, so server rendering never needs it.
const modal =
  modalEnabled && typeof window !== "undefined"
    ? createAppKit({
        adapters: [new EthersAdapter()],
        // Everything runs on Hyperliquid: users hold and pay HYPE on HyperEVM.
        networks: [hyperEvm],
        defaultNetwork: hyperEvm,
        projectId,
        metadata: {
          name: "Ketra",
          description: "Quantum perps on Hyperliquid",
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
};

function useModalWallet(): WalletState {
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    if (!modal) return;
    // Every signature in lib/perps goes through whichever wallet the modal connected.
    const sync = () => {
      const current = modal.getIsConnectedState() ? modal.getAddress("eip155") : undefined;
      setAddress(current ? current.toLowerCase() : null);
      setWalletProvider(current ? (modal.getProvider<Eip1193>("eip155") ?? null) : null);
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
  };
}

function useInjectedWallet(): WalletState {
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    const provider = injectedProvider();
    if (!provider) return;
    const update = (accounts: unknown) => setAddress(Array.isArray(accounts) && accounts[0] ? String(accounts[0]).toLowerCase() : null);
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
      setAddress(accounts?.[0] ? accounts[0].toLowerCase() : null);
    }, []),
  };
}

/** The user's normal wallet, picked with Web3Modal when it is configured. */
export const useWallet = modalEnabled ? useModalWallet : useInjectedWallet;
