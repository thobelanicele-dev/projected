import { openAlongside, totalLots, usualLotsFor, usualTotalLotsFor } from "@/app/lib/guard/baseline";
import {
  actionRank,
  strongerAction,
  type ActiveCooldown,
  type GuardAction,
  type GuardBaseline,
  type GuardDay,
  type GuardRules,
  type GuardSeverity,
  type GuardSignal,
  type GuardTrade,
  type TradeMoment,
} from "@/app/lib/guard/types";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** One or two trades an hour is never a "burst", however quiet the trader usually is. */
const BURST_MIN_TRADES = 3;
/** On a losing day, this many heads-ups are enough. The next one becomes a break. */
const WARNINGS_BEFORE_BREAK = 3;
// Money sums pick up tiny rounding errors; without this, a loss of exactly 3%
// could land a hair under a 3% limit.
const ROUNDING = 1e-9;

export interface DaySummary {
  lossesInARow: number;
  /** Today's loss as a % of the balance at the start of the day. 0 when in profit. */
  lossPct: number;
  /** Everything closed today, added up. Below 0 on a losing day. */
  total: number;
  closedTrades: number;
  signals: GuardSignal[];
  atRisk: boolean;
}

/** "You're hurting": how many losses in a row, and how much of the account is gone today. */
export function summariseDay(
  trades: GuardTrade[],
  rules: Pick<GuardRules, "maxLosses" | "maxDailyLossPct">,
  day: GuardDay,
  startBalance: number
): DaySummary {
  const closed = trades
    .filter((t) => t.closedAt !== null && t.closedAt >= day.start && t.closedAt < day.end)
    .sort((a, b) => a.closedAt! - b.closedAt!);

  let lossesInARow = 0;
  let total = 0;
  for (const t of closed) {
    const profit = t.profit ?? 0;
    total += profit;
    // A trade that ends exactly level neither adds to a streak nor ends it.
    if (profit < 0) lossesInARow += 1;
    else if (profit > 0) lossesInARow = 0;
  }
  const lossPct = total < 0 && startBalance > 0 ? (-total / startBalance) * 100 : 0;

  const signals: GuardSignal[] = [];
  if (lossesInARow >= rules.maxLosses) {
    signals.push({ kind: "loss_streak", losses: lossesInARow, limit: rules.maxLosses });
  }
  if (lossPct + ROUNDING >= rules.maxDailyLossPct) {
    signals.push({ kind: "daily_loss", lossPct, limitPct: rules.maxDailyLossPct });
  }
  return { lossesInARow, lossPct, total, closedTrades: closed.length, signals, atRisk: signals.length > 0 };
}

/**
 * Is this a bigger bet than usual? Compares lots, unless it's an instrument this
 * trader rarely uses: a lot means something different on each one, so then the
 * money at risk is the fairer measure. At most one signal, so nobody is told
 * the same thing twice.
 */
function sizeSignal(
  trade: GuardTrade,
  trades: GuardTrade[],
  baseline: GuardBaseline,
  sizeMultiplier: number,
  startBalance: number
): GuardSignal | null {
  const tooBig = (times: number) => times + ROUNDING >= sizeMultiplier;
  const usualPct = baseline.medianRiskPct;
  const riskPct = trade.riskAmount !== null && startBalance > 0 ? (trade.riskAmount / startBalance) * 100 : null;
  const canCompareRisk = usualPct !== null && usualPct > 0 && riskPct !== null;
  const rarelyTraded = baseline.trusted && baseline.medianLotsBySymbol[trade.symbol] === undefined;

  if (!(rarelyTraded && canCompareRisk)) {
    const usualLots = usualLotsFor(baseline, trade.symbol);
    const times = usualLots > 0 ? trade.lots / usualLots : 0;
    if (tooBig(times)) return { kind: "big_size", lots: trade.lots, usualLots, times };

    // Several normal-sized trades at once add up to one big one.
    const others = openAlongside(trade, trades);
    const usualTotal = usualTotalLotsFor(baseline, trade.symbol);
    const lots = totalLots([trade, ...others]);
    if (others.length > 0 && usualTotal > 0 && tooBig(lots / usualTotal)) {
      return { kind: "stacked_size", trades: others.length + 1, lots, usualLots: usualTotal, times: lots / usualTotal };
    }
  }
  if (canCompareRisk && tooBig(riskPct / usualPct)) {
    return { kind: "big_risk", riskPct, usualPct, times: riskPct / usualPct };
  }
  return null;
}

/** "You're acting on it": is this trade bigger or faster than usual, judged as it was opened? */
export function escalationSignals(
  trade: GuardTrade,
  trades: GuardTrade[],
  baseline: GuardBaseline,
  rules: Pick<GuardRules, "sizeMultiplier" | "minutesAfterLoss" | "burstMultiplier">,
  startBalance: number
): GuardSignal[] {
  const signals: GuardSignal[] = [];

  const size = sizeSignal(trade, trades, baseline, rules.sizeMultiplier, startBalance);
  if (size) signals.push(size);

  const lastLoss = trades
    .filter((t) => t.id !== trade.id && t.closedAt !== null && t.closedAt <= trade.openedAt && (t.profit ?? 0) < 0)
    .reduce((latest, t) => Math.max(latest, t.closedAt!), -Infinity);
  const minutes = (trade.openedAt - lastLoss) / MINUTE_MS;
  // Someone who always trades fast is only "too quick" at half their usual wait.
  const windowMinutes = Math.min(rules.minutesAfterLoss, (baseline.usualPauseMinutes ?? Infinity) / 2);
  if (minutes <= windowMinutes) {
    signals.push({ kind: "quick_after_loss", minutes, windowMinutes });
  }

  const lastHour = trades.filter(
    (t) => t.id !== trade.id && t.openedAt > trade.openedAt - HOUR_MS && t.openedAt <= trade.openedAt
  ).length + 1;
  if (lastHour >= Math.max(BURST_MIN_TRADES, baseline.tradesPerHour * rules.burstMultiplier)) {
    signals.push({ kind: "burst", trades: lastHour, usualPerHour: baseline.tradesPerHour });
  }
  return signals;
}

export interface GuardInput {
  /** Every trade from today, plus any that touch the hour before `trade` opened. Includes `trade`. */
  trades: GuardTrade[];
  trade: GuardTrade;
  /** Whether `trade` has just opened or just closed. */
  moment: TradeMoment;
  baseline: GuardBaseline;
  rules: GuardRules;
  day: GuardDay;
  startBalance: number;
  activeCooldown: ActiveCooldown | null;
  /** How many times today the guard already spoke up about a trade being opened. */
  earlierWarnings: number;
  now: number;
}

export interface GuardDecision {
  signals: GuardSignal[];
  severity: GuardSeverity;
  action: GuardAction;
  /** When the pause ends. Null for "none" and "warning". */
  cooldownEndsAt: number | null;
}

const NOTHING: GuardDecision = { signals: [], severity: "none", action: "none", cooldownEndsAt: null };

function cooldownEnd(action: GuardAction, rules: GuardRules, day: GuardDay, now: number): number | null {
  switch (action) {
    case "wait":
      return now + rules.waitMinutes * MINUTE_MS;
    case "timeout":
      return now + rules.timeoutMinutes * MINUTE_MS;
    case "lock":
      // Close to the end of the day, a lock still lasts at least one long break.
      return Math.max(day.end, now + rules.timeoutMinutes * MINUTE_MS);
    default:
      return null;
  }
}

/** Looks at one trade opening or closing and decides whether, and how firmly, to step in. */
export function evaluateTrade(input: GuardInput): GuardDecision {
  const { trades, trade, moment, baseline, rules, day, startBalance, activeCooldown, earlierWarnings, now } = input;
  if (!rules.enabled) return NOTHING;

  const today = summariseDay(trades, rules, day, startBalance);
  const escalation = escalationSignals(trade, trades, baseline, rules, startBalance);

  const onBreak = activeCooldown !== null && activeCooldown.endsAt > now;
  // Any trade opened during a break counts, even a normal one. Trades that were
  // already open when the break began don't.
  const duringBreak = onBreak && moment === "open" && trade.openedAt > activeCooldown.startsAt;
  if (duringBreak) escalation.unshift({ kind: "during_break" });

  // Only speak up about something new. An opening trade is news if it's bigger
  // or faster than usual, or opened during a break; a closing one is news if it's a loss that leaves the
  // trader at or past their limit.
  const isNews = moment === "open" ? escalation.length > 0 : today.atRisk && (trade.profit ?? 0) < 0;
  if (!isNews) return NOTHING;

  const signals = [...today.signals];
  const warningsIgnored = moment === "open" && today.total < 0 && earlierWarnings >= WARNINGS_BEFORE_BREAK;
  if (warningsIgnored) signals.push({ kind: "warnings_ignored", warnings: earlierWarnings });
  signals.push(...escalation);

  const hurting = today.atRisk || duringBreak || warningsIgnored;
  const severity: GuardSeverity = hurting && escalation.length > 0 ? "high" : "low";
  let action: GuardAction = severity === "high" ? rules.highResponse : rules.lowResponse;

  if (onBreak) {
    // Still chasing losses during a pause: the pause isn't enough, so go one step up.
    if (severity === "high" && moment === "open" && actionRank(action) <= actionRank(activeCooldown.level)) {
      action = activeCooldown.level === "wait" ? "timeout" : "lock";
    }
    // A pause can get longer or firmer, never shorter or softer.
    const level = strongerAction<GuardAction>(action, activeCooldown.level);
    const end = Math.max(activeCooldown.endsAt, cooldownEnd(action, rules, day, now) ?? 0);
    return { signals, severity, action: level, cooldownEndsAt: end };
  }

  return {
    signals,
    severity,
    action,
    cooldownEndsAt: cooldownEnd(action, rules, day, now),
  };
}
