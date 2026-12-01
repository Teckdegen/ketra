/**
 * Ketra's black-and-white palette as CSS variables (globals.css, `.trade-root`), so light and dark mode switch
 * without re-rendering. Green and red stay for long/short and PnL.
 */
export const theme = {
  page: "var(--tr-page)",
  panel: "var(--tr-panel)",
  raised: "var(--tr-raised)",
  line: "var(--tr-line)",
  grid: "var(--tr-grid)",
  text: "var(--tr-text)",
  muted: "var(--tr-muted)",
  up: "var(--tr-up)",
  down: "var(--tr-down)",
  upFaint: "var(--tr-up-faint)",
  downFaint: "var(--tr-down-faint)",
  upBar: "var(--tr-up-bar)",
  downBar: "var(--tr-down-bar)",
  /** Primary buttons, active tabs and the account chip: white on dark, black on light. */
  accent: "var(--tr-accent)",
  accentText: "var(--tr-accent-text)",
  /** Text on green and red buttons. */
  onSide: "var(--tr-on-side)",
};

/** Resolve a `var(--name)` from the theme to the color it currently has, for canvas drawing (the chart). */
export function resolve(value: string, element: Element | null) {
  const name = /var\((--[^)]+)\)/.exec(value)?.[1];
  if (!name || !element) return value;
  return getComputedStyle(element).getPropertyValue(name).trim() || value;
}

export type Mode = "light" | "dark";

/** Decimal places that a tick size implies, e.g. 0.1 → 1, 0.0001 → 4. */
export function decimalsOf(step: number) {
  if (!step || step >= 1) return 0;
  return Math.min(10, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
}

export function price(value: number | null | undefined, places: number) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
}

export function usd(value: number | null | undefined, places = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places })}`;
}

export function compact(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `$${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(value)}`;
}

export function size(value: number, step: number) {
  const places = Math.min(8, decimalsOf(step));
  return Number(value.toFixed(places)).toLocaleString("en-US", { maximumFractionDigits: places });
}

export function percent(value: number | null | undefined, places = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(places)}%`;
}

export function time(ms: number) {
  return new Date(ms).toLocaleTimeString("en-US", { hour12: false });
}

export function dateTime(ms: number) {
  return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Order-book sizes: short enough to fit a column (≤4 decimals, fewer as numbers grow, none from 10,000 up). */
export function bookSize(value: number) {
  if (!Number.isFinite(value)) return "—";
  const places = value >= 10_000 ? 0 : value >= 100 ? 2 : value >= 1 ? 3 : 4;
  const text = value.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: places });
  return text === "0" && value > 0 ? "<0.0001" : text;
}
