export type SavedWallet = {
  id: string;
  seed: string;
  phrase?: string;
  avatar: string;
  address: string;
};

const LIST = "ketra-wallets";
const ACTIVE = "ketra-active-wallet";
const LEGACY = "ketra-owner-seed";
const LOCK = "ketra-lock";
const SET_ASIDE = "ketra-locked-wallets";
/** Fired on this window when the stored wallets are wiped. */
export const WALLETS_CHANGED = "ketra-wallets-changed";

const SEED = /^[0-9a-f]{64}$/;

function valid(value: unknown): value is SavedWallet {
  if (!value || typeof value !== "object") return false;
  const item = value as SavedWallet;
  if (typeof item.seed !== "string" || !SEED.test(item.seed)) return false;
  if (item.phrase !== undefined && typeof item.phrase !== "string") return false;
  return typeof item.id === "string" && typeof item.avatar === "string" && typeof item.address === "string";
}

function parseList(raw: string | null): unknown[] {
  try {
    const parsed = JSON.parse(raw || "[]") as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * The app used to seal seeds under a 6-character device password. That password is gone, and a sealed seed
 * cannot be opened without it, so those entries move to SET_ASIDE instead of being deleted. Reconnecting the
 * same wallet derives the same key again.
 */
function setAsideLocked() {
  const lock = localStorage.getItem(LOCK);
  if (lock === null) return;
  const entries = parseList(localStorage.getItem(LIST));
  const sealed = entries.filter((entry) => !valid(entry));
  const kept = entries.filter(valid);
  if (sealed.length) {
    const previous = parseList(localStorage.getItem(SET_ASIDE));
    localStorage.setItem(SET_ASIDE, JSON.stringify([...previous, { lock, wallets: sealed }]));
  }
  localStorage.setItem(LIST, JSON.stringify(kept));
  localStorage.removeItem(LOCK);
}

function persist(wallets: SavedWallet[], activeId: string) {
  const stored = wallets.map((wallet) => ({
    id: wallet.id,
    seed: wallet.seed,
    phrase: wallet.phrase || "",
    avatar: wallet.avatar,
    address: wallet.address,
  }));
  localStorage.setItem(LIST, JSON.stringify(stored));
  if (wallets.some((wallet) => wallet.id === activeId)) localStorage.setItem(ACTIVE, activeId);
  else localStorage.removeItem(ACTIVE);
}

export function readWallets() {
  setAsideLocked();
  const wallets = parseList(localStorage.getItem(LIST)).filter(valid);
  // Older builds kept a single seed under its own key.
  const legacy = localStorage.getItem(LEGACY) ?? "";
  if (SEED.test(legacy) && !wallets.some((wallet) => wallet.seed === legacy)) {
    wallets.unshift({ id: crypto.randomUUID(), seed: legacy, avatar: crypto.randomUUID(), address: "" });
  }
  localStorage.removeItem(LEGACY);
  let activeId = localStorage.getItem(ACTIVE) ?? "";
  if (!wallets.some((wallet) => wallet.id === activeId)) activeId = wallets[0]?.id ?? "";
  persist(wallets, activeId);
  return { wallets, activeId };
}

export function addWallet(seed: string, address = "", phrase = "") {
  const state = readWallets();
  const existing = state.wallets.find((wallet) => wallet.seed === seed);
  if (existing) {
    if (address) existing.address = address;
    if (phrase) existing.phrase = phrase;
    persist(state.wallets, existing.id);
    return existing;
  }
  const wallet: SavedWallet = { id: crypto.randomUUID(), seed, phrase, avatar: crypto.randomUUID(), address };
  state.wallets.push(wallet);
  persist(state.wallets, wallet.id);
  return wallet;
}

export function removeWallet(id: string) {
  const state = readWallets();
  const index = state.wallets.findIndex((wallet) => wallet.id === id);
  if (index < 0) return state;
  const wallets = state.wallets.filter((wallet) => wallet.id !== id);
  const activeId = state.activeId === id ? (wallets[index] ?? wallets[index - 1])?.id ?? "" : state.activeId;
  persist(wallets, activeId);
  return { wallets, activeId };
}

export function setActive(id: string) {
  const state = readWallets();
  if (!state.wallets.some((wallet) => wallet.id === id)) return state;
  persist(state.wallets, id);
  return { wallets: state.wallets, activeId: id };
}

export function rememberAddress(id: string, address: string) {
  const state = readWallets();
  const wallet = state.wallets.find((item) => item.id === id);
  if (!wallet) return state;
  wallet.address = address;
  persist(state.wallets, state.activeId);
  return state;
}

/** True when this browser holds a wallet key. */
export function hasDeviceWallet() {
  return readWallets().wallets.length > 0;
}

/** True when at least one wallet already has an on-chain account address. */
export function hasDeviceAccount() {
  return readWallets().wallets.some((wallet) => Boolean(wallet.address));
}

/** Wipe every Ketra key on this browser (wallets, set-aside wallets, settings) and start fresh. */
export function clearWallets() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && key.startsWith("ketra-")) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    } catch {
      /* private mode */
    }
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(WALLETS_CHANGED));
}

/** Full factory reset: clear storage, then hard-navigate to create so UI state is brand new. */
export function resetDevice(to = "/create") {
  clearWallets();
  if (typeof window !== "undefined") window.location.replace(to);
}
