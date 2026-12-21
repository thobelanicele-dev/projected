// Shared shapes for the Behaviour Guard. The guard only ever reads trades; it
// can't place, change or close anything at the broker.

export type GuardAction = "none" | "warning" | "wait" | "timeout" | "lock";
export type GuardResponse = Exclude<GuardAction, "none">;
export type GuardSeverity = "none" | "low" | "high";
export type TradeMoment = "open" | "close";

/** Weakest to strongest, so two actions can be compared by position. */
export const ACTION_ORDER: readonly GuardAction[] = ["none", "warning", "wait", "timeout", "lock"];

export function actionRank(action: GuardAction): number {
  return ACTION_ORDER.indexOf(action);
}

export function strongerAction<T extends GuardAction>(a: T, b: T): T {
  return actionRank(a) >= actionRank(b) ? a : b;
}

export interface GuardTrade {
  /** The broker's id for this trade. */
  id: string;
  symbol: string;
  side: "buy" | "sell";
  lots: number;
  openedAt: number;
  closedAt: number | null;
  /** What the trade made or lost after fees. Null while it's still open. */
  profit: number | null;
  /** Money at risk if the stop loss is hit. Null when there is no stop loss. */
  riskAmount: number | null;
}

export interface GuardRules {
  enabled: boolean;
  maxLosses: number;
  maxDailyLossPct: number;
  /** The trader's own idea of a normal size, used until there's enough history. */
  usualLots: number;
  sizeMultiplier: number;
  minutesAfterLoss: number;
  burstMultiplier: number;
  lowResponse: GuardResponse;
  highResponse: GuardResponse;
  waitMinutes: number;
  timeoutMinutes: number;
  /** "HH:MM", in the trader's timezone. */
  resetTime: string;
  timezone: string;
}

export interface GuardBaseline {
  /** How many past trades this is based on. */
  sampleSize: number;
  /** False until there are enough past trades; the trader's own figures are used instead. */
  trusted: boolean;
  medianLots: number;
  /** Only instruments with enough trades of their own. */
  medianLotsBySymbol: Record<string, number>;
  /** The usual combined size when positions in the same direction are open together. */
  medianTotalLots: number;
  medianTotalLotsBySymbol: Record<string, number>;
  /** Null until enough past trades had a stop loss. */
  medianRiskPct: number | null;
  tradesPerHour: number;
  /** A short but ordinary wait between closing one trade and opening the next. Null until trusted. */
  usualPauseMinutes: number | null;
}

export type GuardSignal =
  | { kind: "loss_streak"; losses: number; limit: number }
  | { kind: "daily_loss"; lossPct: number; limitPct: number }
  | { kind: "big_size"; lots: number; usualLots: number; times: number }
  | { kind: "stacked_size"; trades: number; lots: number; usualLots: number; times: number }
  | { kind: "big_risk"; riskPct: number; usualPct: number; times: number }
  | { kind: "during_break" }
  | { kind: "warnings_ignored"; warnings: number }
  | { kind: "quick_after_loss"; minutes: number; windowMinutes: number }
  | { kind: "burst"; trades: number; usualPerHour: number };

export interface ActiveCooldown {
  level: GuardResponse;
  startsAt: number;
  endsAt: number;
}

export interface GuardDay {
  start: number;
  end: number;
}
