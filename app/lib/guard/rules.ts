import { isValidTimezone } from "@/app/lib/guard/tradingDay";
import { actionRank, type GuardResponse, type GuardRules } from "@/app/lib/guard/types";

export const DEFAULT_RULES: GuardRules = {
  enabled: true,
  maxLosses: 3,
  maxDailyLossPct: 3,
  usualLots: 0.5,
  sizeMultiplier: 2,
  minutesAfterLoss: 5,
  burstMultiplier: 3,
  lowResponse: "warning",
  highResponse: "timeout",
  waitMinutes: 10,
  timeoutMinutes: 60,
  resetTime: "00:00",
  timezone: "UTC",
};

type Direction = "stricter" | "looser" | "same";

// Which way each number has to move to make the guard stricter.
const LOWER_IS_STRICTER = [
  "maxLosses",
  "maxDailyLossPct",
  "usualLots",
  "sizeMultiplier",
  "burstMultiplier",
] as const;
const HIGHER_IS_STRICTER = ["minutesAfterLoss", "waitMinutes", "timeoutMinutes"] as const;
const RESPONSES = ["lowResponse", "highResponse"] as const;

function compare(from: number, to: number, lowerIsStricter: boolean): Direction {
  if (from === to) return "same";
  return to < from === lowerIsStricter ? "stricter" : "looser";
}

export function changeDirection(field: keyof GuardRules, from: GuardRules, to: GuardRules): Direction {
  if (from[field] === to[field]) return "same";
  if (field === "enabled") return to.enabled ? "stricter" : "looser";
  if ((LOWER_IS_STRICTER as readonly string[]).includes(field)) {
    return compare(from[field] as number, to[field] as number, true);
  }
  if ((HIGHER_IS_STRICTER as readonly string[]).includes(field)) {
    return compare(from[field] as number, to[field] as number, false);
  }
  if ((RESPONSES as readonly string[]).includes(field)) {
    return compare(actionRank(from[field] as GuardResponse), actionRank(to[field] as GuardResponse), false);
  }
  // Moving the reset time or timezone could end a lock early, so it always waits.
  return "looser";
}

export interface RuleChange {
  /** The rules to use from this moment: the old ones with only the stricter changes applied. */
  applyNow: GuardRules;
  stricter: (keyof GuardRules)[];
  /** Fields that have to wait for the next trading day. */
  looser: (keyof GuardRules)[];
}

/** Splits a change into what can apply now (stricter) and what has to wait (looser). */
export function splitRuleChange(current: GuardRules, requested: GuardRules): RuleChange {
  const stricter: (keyof GuardRules)[] = [];
  const looser: (keyof GuardRules)[] = [];
  for (const field of Object.keys(current) as (keyof GuardRules)[]) {
    const direction = changeDirection(field, current, requested);
    if (direction === "stricter") stricter.push(field);
    if (direction === "looser") looser.push(field);
  }
  const changes = Object.fromEntries(stricter.map((field) => [field, requested[field]]));
  return { applyNow: { ...current, ...changes }, stricter, looser };
}

const LIMITS: Record<
  (typeof LOWER_IS_STRICTER)[number] | (typeof HIGHER_IS_STRICTER)[number],
  { min: number; max: number; whole?: boolean; label: string }
> = {
  maxLosses: { min: 1, max: 20, whole: true, label: "Losses in a row" },
  maxDailyLossPct: { min: 0.1, max: 100, label: "Most you can lose in a day" },
  usualLots: { min: 0.01, max: 1000, label: "Usual trade size" },
  sizeMultiplier: { min: 1.1, max: 20, label: "When a trade is too big" },
  burstMultiplier: { min: 1.1, max: 20, label: "Too many trades in an hour" },
  minutesAfterLoss: { min: 0, max: 240, whole: true, label: "Wait after a loss" },
  waitMinutes: { min: 1, max: 240, whole: true, label: "Short break" },
  timeoutMinutes: { min: 1, max: 1440, whole: true, label: "Your break" },
};

const isResponse = (value: unknown): value is GuardResponse =>
  value === "warning" || value === "wait" || value === "timeout" || value === "lock";

/** Checks rules sent by the browser. Returns clean rules, or a message saying what to fix. */
export function parseRules(input: unknown): { rules: GuardRules } | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "Please fill in your rules." };
  const raw = input as Record<string, unknown>;

  const numbers: Partial<Record<keyof typeof LIMITS, number>> = {};
  for (const [field, limit] of Object.entries(LIMITS) as [keyof typeof LIMITS, (typeof LIMITS)["maxLosses"]][]) {
    const value = raw[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < limit.min || value > limit.max) {
      return { error: `${limit.label} must be a number from ${limit.min} to ${limit.max}.` };
    }
    if (limit.whole && !Number.isInteger(value)) return { error: `${limit.label} must be a whole number.` };
    numbers[field] = value;
  }

  const { enabled, lowResponse, highResponse, resetTime, timezone } = raw;
  if (typeof enabled !== "boolean") return { error: "Choose whether the guard is on or off." };
  if (!isResponse(lowResponse) || !isResponse(highResponse)) {
    return { error: "Choose what the guard should do for each kind of warning sign." };
  }
  if (actionRank(highResponse) < actionRank(lowResponse)) {
    return { error: "One sign can't get a longer break than two signs together." };
  }
  if (numbers.timeoutMinutes! < numbers.waitMinutes!) {
    return { error: "Your break can't be shorter than a short break." };
  }
  if (typeof resetTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(resetTime)) {
    return { error: "Your day needs a start time, like 00:00." };
  }
  if (typeof timezone !== "string" || !isValidTimezone(timezone)) {
    return { error: "Choose a timezone from the list." };
  }

  return {
    rules: {
      ...(numbers as Record<keyof typeof LIMITS, number>),
      enabled,
      lowResponse,
      highResponse,
      resetTime,
      timezone,
    },
  };
}
