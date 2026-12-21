import { isLocalDatabase } from "@/app/lib/localDatabase";
import type { GuardTrade } from "@/app/lib/guard/types";

/** Pretend trades must never reach the real site, or a real database from this computer. */
export function simulatorAllowed(): boolean {
  return process.env.NODE_ENV === "development" && isLocalDatabase(process.env.DATABASE_URL);
}

export const SIMULATOR_BALANCE = 10_000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Thirty calm trades over the ten days before today: three a day, one size, small wins and losses. */
export function normalHistory(dayStart: number, usualLots: number): GuardTrade[] {
  return Array.from({ length: 30 }, (_, i) => {
    const openedAt = dayStart - (Math.floor(i / 3) + 1) * DAY_MS + (8 + (i % 3) * 3) * HOUR_MS;
    return {
      id: `sim-history-${i}`,
      symbol: "EUR/USD",
      side: i % 2 === 0 ? "buy" : "sell",
      lots: usualLots,
      openedAt,
      closedAt: openedAt + 45 * 60_000,
      profit: i % 5 < 3 ? 60 : -45,
      riskAmount: 50,
    };
  });
}

export interface ScenarioStep {
  label: string;
  /** Opens a trade this many times the usual size, or closes the open one with this result. */
  open?: number;
  close?: number;
}

/** A small loss, then doubling up again and again to win it back. */
export const REVENGE_DAY: ScenarioStep[] = [
  { label: "Opens a normal trade", open: 1 },
  { label: "Loses $40", close: -40 },
  { label: "Jumps straight back in at double the size", open: 2 },
  { label: "Loses $90", close: -90 },
  { label: "Doubles again to win it back", open: 4 },
  { label: "Loses $210", close: -210 },
  { label: "Ignores the break and doubles once more", open: 8 },
];
