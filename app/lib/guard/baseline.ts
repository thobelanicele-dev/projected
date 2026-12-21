import type { GuardBaseline, GuardRules, GuardTrade } from "@/app/lib/guard/types";

/** How many of the latest finished trades describe "normal". */
export const BASELINE_TRADES = 30;
/** Fewer than this and we use the trader's own figures instead. */
export const BASELINE_MIN_TRADES = 20;
/** Lot sizes mean different things on gold and EUR/USD, so compare like with like when we can. */
export const SYMBOL_MIN_TRADES = 10;
const DEFAULT_TRADES_PER_HOUR = 2;

const HOUR_MS = 60 * 60 * 1000;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Positions already open in the same instrument and direction when this one was opened. */
export function openAlongside(trade: GuardTrade, trades: GuardTrade[]): GuardTrade[] {
  return trades.filter(
    (t) =>
      t.id !== trade.id &&
      t.symbol === trade.symbol &&
      t.side === trade.side &&
      t.openedAt <= trade.openedAt &&
      (t.closedAt === null || t.closedAt > trade.openedAt)
  );
}

export function totalLots(trades: GuardTrade[]): number {
  return trades.reduce((sum, t) => sum + t.lots, 0);
}

/**
 * What's normal for this trader. Only trades finished before today count, so a
 * bad day can't make its own oversized trades look ordinary.
 */
export function computeBaseline(
  trades: GuardTrade[],
  rules: Pick<GuardRules, "usualLots">,
  dayStart: number,
  balance: number
): GuardBaseline {
  const past = trades
    .filter((t) => t.closedAt !== null && t.closedAt < dayStart)
    .sort((a, b) => b.closedAt! - a.closedAt!)
    .slice(0, BASELINE_TRADES);

  if (past.length < BASELINE_MIN_TRADES) {
    return {
      sampleSize: past.length,
      trusted: false,
      medianLots: rules.usualLots,
      medianLotsBySymbol: {},
      medianTotalLots: rules.usualLots,
      medianTotalLotsBySymbol: {},
      medianRiskPct: null,
      tradesPerHour: DEFAULT_TRADES_PER_HOUR,
      usualPauseMinutes: null,
    };
  }

  const total = (t: GuardTrade) => totalLots([t, ...openAlongside(t, past)]);
  const medianLotsBySymbol: Record<string, number> = {};
  const medianTotalLotsBySymbol: Record<string, number> = {};
  for (const symbol of new Set(past.map((t) => t.symbol))) {
    const own = past.filter((t) => t.symbol === symbol);
    if (own.length < SYMBOL_MIN_TRADES) continue;
    medianLotsBySymbol[symbol] = median(own.map((t) => t.lots))!;
    medianTotalLotsBySymbol[symbol] = median(own.map(total))!;
  }

  // Only hours with at least one trade count, so nights and weekends don't
  // drag the figure down to nothing.
  const perHour = new Map<number, number>();
  for (const t of past) {
    const hour = Math.floor(t.openedAt / HOUR_MS);
    perHour.set(hour, (perHour.get(hour) ?? 0) + 1);
  }

  // The quickest quarter of their usual waits, so naturally fast traders aren't
  // told off for trading at their own pace.
  const pauses = past
    .map((t) => {
      const closedBefore = past.filter((p) => p.closedAt! <= t.openedAt).map((p) => p.closedAt!);
      return (t.openedAt - Math.max(...closedBefore)) / 60_000;
    })
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const risks = past.filter((t) => t.riskAmount !== null).map((t) => (t.riskAmount! / balance) * 100);

  return {
    sampleSize: past.length,
    trusted: true,
    medianLots: median(past.map((t) => t.lots))!,
    medianLotsBySymbol,
    medianTotalLots: median(past.map(total))!,
    medianTotalLotsBySymbol,
    medianRiskPct: balance > 0 && risks.length >= SYMBOL_MIN_TRADES ? median(risks) : null,
    tradesPerHour: median([...perHour.values()])!,
    usualPauseMinutes: pauses[Math.floor(pauses.length / 4)] ?? null,
  };
}

export function usualLotsFor(baseline: GuardBaseline, symbol: string): number {
  return baseline.medianLotsBySymbol[symbol] ?? baseline.medianLots;
}

export function usualTotalLotsFor(baseline: GuardBaseline, symbol: string): number {
  return baseline.medianTotalLotsBySymbol[symbol] ?? baseline.medianTotalLots;
}
