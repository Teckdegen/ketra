"use client";

import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import type { Candle, Timeframe } from "@/lib/perps/client";
import { usePoll } from "@/lib/perps/client";
import { resolve, theme, type Mode } from "./format";

const FRAMES: [Timeframe, string][] = [
  ["1m", "1m"],
  ["5m", "5m"],
  ["15m", "15m"],
  ["30m", "30m"],
  ["1h", "1h"],
  ["4h", "4h"],
  ["1d", "1D"],
  ["1w", "1W"],
];

type Kind = "candles" | "line" | "area";
const KIND = "ketra-perps-chart";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const UP = "var(--tr-candle-up)";
const DOWN = "var(--tr-candle-down)";

/** Bars shown by "Reset zoom" and by "Max zoom". */
const RESET_BARS = 110;
const MAX_ZOOM_BARS = 30;

/** A horizontal level drawn on the chart: the trader's entry, liquidation, TP/SL and resting orders. */
export type ChartLine = { price: number; title: string; tone: "up" | "down" | "warn" | "muted"; solid?: boolean };
const TONES = { up: "var(--tr-up)", down: "var(--tr-down)", warn: "#f5a524", muted: "var(--tr-muted)" };

function KindIcon({ kind }: { kind: Kind }) {
  if (kind === "candles") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M8 3v3M8 15v6M16 3v6M16 17v4" />
        <rect x="5.5" y="6" width="5" height="9" rx="1.5" />
        <rect x="13.5" y="9" width="5" height="8" rx="1.5" />
      </svg>
    );
  }
  if (kind === "line") {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 16 5-5 4 3 9-8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
      <path d="M3 20v-5l5-5 4 3 9-8v15H3Z" />
    </svg>
  );
}

export function Chart({
  mode,
  market,
  timeframe,
  onTimeframe,
  precision,
  lines = [],
}: {
  mode: Mode;
  market: string;
  timeframe: Timeframe;
  onTimeframe: (next: Timeframe) => void;
  precision: number;
  lines?: ChartLine[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<SeriesType> | null>(null);
  const zoomed = useRef("");
  const drawn = useRef<IPriceLine[]>([]);
  const [seriesKey, setSeriesKey] = useState(0);
  const [kind, setKind] = useState<Kind>("candles");
  const { data, error } = usePoll<{ candles: Candle[] }>(`/api/perps/candles?market=${market}&timeframe=${timeframe}`, 5000);
  const bars = data?.candles ?? [];

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KIND);
      if (saved === "candles" || saved === "line" || saved === "area") queueMicrotask(() => setKind(saved));
    } catch {}
  }, []);

  useEffect(() => {
    if (!box.current) return;
    const instance = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, fontSize: 11, fontFamily: MONO, attributionLogo: true },
      grid: { vertLines: { visible: false }, horzLines: { style: LineStyle.Dotted } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0, vertLine: { style: LineStyle.Dashed }, horzLine: { style: LineStyle.Dashed } },
    });
    chart.current = instance;
    return () => {
      instance.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  // One series at a time: candles, a close-price line, or an area under it.
  useEffect(() => {
    const instance = chart.current;
    const element = box.current;
    if (!instance || !element) return;
    if (series.current) instance.removeSeries(series.current);
    const up = resolve(UP, element);
    const down = resolve(DOWN, element);
    const shared = {
      lastValueVisible: true,
      priceLineVisible: true,
      priceLineStyle: LineStyle.Dashed,
      priceLineColor: up,
      // Axis labels land on multiples of minMove, so it must match the market's tick or cheap tokens get no labels.
      priceFormat: { type: "price" as const, precision, minMove: 1 / 10 ** precision },
    };
    series.current =
      kind === "candles"
        ? instance.addSeries(CandlestickSeries, { ...shared, upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false })
        : kind === "line"
          ? instance.addSeries(LineSeries, { ...shared, color: up, lineWidth: 2 })
          : instance.addSeries(AreaSeries, { ...shared, lineColor: up, lineWidth: 2, topColor: `${up}55`, bottomColor: `${up}00` });
    zoomed.current = "";
    drawn.current = [];
    queueMicrotask(() => setSeriesKey((value) => value + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, mode]);

  // The trader's levels on this market, redrawn whenever they move (2 s account poll) or the series is rebuilt.
  const lineKey = lines.map((line) => `${line.title}@${line.price}`).join("|");
  useEffect(() => {
    const current = series.current;
    const element = box.current;
    if (!current || !element) return;
    for (const line of drawn.current) current.removePriceLine(line);
    drawn.current = lines
      .filter((line) => Number.isFinite(line.price) && line.price > 0)
      .map((line) =>
        current.createPriceLine({
          price: line.price,
          title: line.title,
          color: resolve(TONES[line.tone], element),
          lineWidth: 1,
          lineStyle: line.solid ? LineStyle.Solid : LineStyle.Dashed,
          axisLabelVisible: true,
        }),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey, seriesKey]);

  // Canvas colors follow light and dark mode.
  useEffect(() => {
    const element = box.current;
    if (!element || !chart.current) return;
    const color = (value: string) => resolve(value, element);
    chart.current.applyOptions({
      layout: { background: { type: ColorType.Solid, color: color(theme.panel) }, textColor: color(theme.muted) },
      grid: { horzLines: { color: color(theme.line) } },
      crosshair: { vertLine: { color: color(theme.muted) }, horzLine: { color: color(theme.muted) } },
    });
  }, [mode]);

  useEffect(() => {
    chart.current?.applyOptions({ localization: { priceFormatter: (value: number) => `$${value.toFixed(precision)}` } });
    series.current?.applyOptions({ priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision } });
  }, [precision]);

  useEffect(() => {
    const current = series.current;
    if (!current || !bars.length) return;
    if (kind === "candles") {
      current.setData(bars.map((bar) => ({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close })));
    } else {
      current.setData(bars.map((bar) => ({ time: bar.time as UTCTimestamp, value: bar.close })));
    }
    const last = bars[bars.length - 1];
    const element = box.current;
    if (element) current.applyOptions({ priceLineColor: resolve(last.close >= last.open ? UP : DOWN, element) });
    const key = `${market}|${timeframe}|${kind}`;
    if (zoomed.current !== key) {
      zoomTo(RESET_BARS);
      zoomed.current = key;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, market, timeframe, kind, mode]);

  function zoomTo(count: number) {
    const total = bars.length;
    if (!chart.current || !total) return;
    chart.current.timeScale().setVisibleLogicalRange({ from: Math.max(0, total - count), to: total + 3 });
  }

  function pickKind(next: Kind) {
    setKind(next);
    try {
      localStorage.setItem(KIND, next);
    } catch {}
  }

  /** Segmented control: a filled track, the active option lifted onto a raised chip. */
  const track = "chart-seg flex items-center gap-0.5 rounded-[10px] p-[3px]";
  const chip = (active: boolean) => ({
    background: active ? theme.panel : "transparent",
    color: active ? theme.text : theme.muted,
    boxShadow: active ? "0 1px 2px rgba(0,0,0,0.18), inset 0 0 0 1px var(--tr-line)" : "none",
  });

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b px-3" style={{ borderColor: theme.line }}>
        <div className={`${track} min-w-0 overflow-x-auto`} style={{ background: theme.raised }} role="radiogroup" aria-label="Timeframe">
          {FRAMES.map(([frame, label]) => (
            <button
              key={frame}
              type="button"
              role="radio"
              aria-checked={frame === timeframe}
              onClick={() => onTimeframe(frame)}
              className="h-7 min-w-[38px] shrink-0 rounded-[7px] px-2.5 text-[12px] font-semibold tracking-[-0.01em] tabular-nums transition-colors"
              style={chip(frame === timeframe)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={`${track} ml-auto shrink-0`} style={{ background: theme.raised }} role="radiogroup" aria-label="Chart type">
          {(["candles", "line", "area"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => pickKind(value)}
              aria-label={`${value} chart`}
              title={value === "candles" ? "Candles" : value === "line" ? "Line" : "Area"}
              className="flex h-7 w-8 items-center justify-center rounded-[7px] transition-colors"
              style={chip(kind === value)}
            >
              <KindIcon kind={value} />
            </button>
          ))}
        </div>
      </div>

      <div ref={box} className="min-h-0 flex-1" />

      <div className="pointer-events-none absolute right-24 bottom-9 z-10 flex gap-2">
        {[
          ["Reset zoom", RESET_BARS],
          ["Max zoom", MAX_ZOOM_BARS],
        ].map(([label, count]) => (
          <button
            key={label}
            type="button"
            onClick={() => zoomTo(count as number)}
            className="pointer-events-auto rounded-full px-3 py-1.5 text-[12px] font-medium"
            style={{ background: theme.raised, color: theme.text }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && !bars.length ? (
        <p className="absolute inset-x-0 top-1/2 z-10 text-center text-[13px]" style={{ color: theme.muted }}>
          Candles unavailable
        </p>
      ) : null}
    </div>
  );
}
