"use client";

import type { Market } from "@/lib/perps/client";
import { entryLiquidation } from "@/lib/perps/risk";
import { price, theme } from "./format";

/** Slider positions 0–1000. Above 100x the scale is logarithmic, so low leverage keeps room on a 1001x pair. */
const STEPS = 1000;

/** Leverage: the value, a slider between the pair's real min and max, and the liquidation price it implies. */
export function LeverageControl({
  market,
  value,
  onChange,
  side,
  reference,
  places,
}: {
  market: Market;
  value: number;
  onChange: (next: number) => void;
  side: "buy" | "sell";
  reference: number;
  places: number;
}) {
  const min = market.minLeverage || 1;
  const max = Math.max(min, market.maxLeverage);
  const log = max > 100;
  const clamp = (next: number) => Math.max(min, Math.min(max, Math.round(next) || min));
  const toPosition = (lev: number) =>
    max === min ? STEPS : log ? (Math.log(lev / min) / Math.log(max / min)) * STEPS : ((lev - min) / (max - min)) * STEPS;
  const fromPosition = (position: number) => clamp(log ? min * Math.pow(max / min, position / STEPS) : min + ((max - min) * position) / STEPS);
  const lev = clamp(value);
  const fill = (toPosition(lev) / STEPS) * 100;
  const liquidation = reference > 0 ? entryLiquidation(market, side, reference, lev) : null;
  const high = lev >= Math.max(20, max * 0.5);

  return (
    <div className="rounded-xl px-3.5 pt-3 pb-3.5" style={{ background: theme.raised }}>
      <div className="flex items-center justify-between">
        <span className="text-[13px]" style={{ color: theme.muted }}>Leverage</span>
        <label
          className="flex h-8 items-center rounded-lg px-2.5 text-[15px] font-semibold tabular-nums"
          style={{ background: theme.panel, color: high ? "#f5a524" : theme.text }}
        >
          <input
            value={lev}
            onChange={(event) => onChange(clamp(Number(event.target.value.replace(/\D/g, ""))))}
            inputMode="numeric"
            aria-label="Leverage"
            size={String(lev).length}
            className="bg-transparent text-right outline-none"
            style={{ color: "inherit" }}
          />
          <span>x</span>
        </label>
      </div>

      <input
        type="range"
        min={0}
        max={STEPS}
        value={Math.round(toPosition(lev))}
        onChange={(event) => onChange(fromPosition(Number(event.target.value)))}
        aria-label="Leverage slider"
        className="lev-range mt-4 w-full"
        style={{ ["--fill" as string]: `${fill}%` }}
      />
      <div className="mt-2 flex justify-between text-[11px] font-medium tabular-nums" style={{ color: theme.muted }}>
        <button type="button" onClick={() => onChange(min)}>{min}x</button>
        <button type="button" onClick={() => onChange(max)} title="Hyperliquid max leverage">{max}x</button>
      </div>

      <div className="mt-3 flex items-center justify-between border-t pt-3 text-[13px]" style={{ borderColor: theme.line }}>
        <span style={{ color: theme.muted }}>Liquidation price</span>
        <span className="font-semibold tabular-nums" style={{ color: theme.text }}>
          {liquidation ? `$${price(liquidation, places)}` : "—"}
        </span>
      </div>
    </div>
  );
}
