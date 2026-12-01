/**
 * Liquidation rules shared by the engine and the order screen, so the estimate a trader sees is the rule that runs.
 *
 * Two models, from whichever platform supplies the pair's real limits:
 *  - LeverUp: liquidated once the position has lost `liqLoss` of its margin (e.g. 85%), per leverage tier.
 *  - Hyperliquid: liquidated once equity falls to the maintenance margin, `maintenanceMarginFraction` of notional.
 */
export type RiskMarket = {
  maintenanceMarginFraction: number;
  leverageTiers?: { maxLeverage: number; liqLoss: number }[];
  /** gTrade: the loss share slides from `start` (at or below startLeverage) to `end` (at or above endLeverage). */
  liqCurve?: { startLeverage: number; endLeverage: number; start: number; end: number };
};

/** The margin-loss share that liquidates at this leverage, or null when the pair uses the maintenance margin. */
export function liqLossAt(market: RiskMarket, leverage: number) {
  const curve = market.liqCurve;
  if (curve) {
    if (leverage <= curve.startLeverage) return curve.start;
    if (leverage >= curve.endLeverage) return curve.end;
    const t = (leverage - curve.startLeverage) / (curve.endLeverage - curve.startLeverage);
    return curve.start + (curve.end - curve.start) * t;
  }
  const tiers = market.leverageTiers;
  if (!tiers?.length) return null;
  return (tiers.find((tier) => leverage <= tier.maxLeverage) ?? tiers[tiers.length - 1]).liqLoss;
}

/** Liquidation price of a position: signed size (long > 0), entry price and the margin behind it. */
export function liquidationPrice(market: RiskMarket, size: number, entry: number, margin: number) {
  const qty = Math.abs(size);
  if (!qty || !entry) return null;
  const leverage = (qty * entry) / margin;
  const loss = liqLossAt(market, leverage);
  let price: number;
  if (loss != null) {
    price = size > 0 ? entry - (loss * margin) / qty : entry + (loss * margin) / qty;
  } else {
    const mmf = market.maintenanceMarginFraction;
    price = size > 0 ? (qty * entry - margin) / (qty * (1 - mmf)) : (margin + qty * entry) / (qty * (1 + mmf));
  }
  return price > 0 ? price : 0;
}

/** True once a position at `mark` should be liquidated. */
export function shouldLiquidate(market: RiskMarket, size: number, entry: number, margin: number, mark: number) {
  const pnl = size * (mark - entry);
  const leverage = (Math.abs(size) * entry) / margin;
  const loss = liqLossAt(market, leverage);
  if (loss != null) return pnl <= -loss * margin;
  return margin + pnl <= Math.abs(size) * mark * market.maintenanceMarginFraction;
}

/** Liquidation price of a fresh position at this leverage (it does not depend on size). */
export function entryLiquidation(market: RiskMarket, side: "buy" | "sell", entry: number, leverage: number) {
  return liquidationPrice(market, side === "buy" ? 1 : -1, entry, entry / leverage);
}
