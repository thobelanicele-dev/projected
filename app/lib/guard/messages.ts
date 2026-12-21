import type { GuardAction, GuardResponse, GuardRules, GuardSignal } from "@/app/lib/guard/types";

// All the guard's wording lives here. Short words, short sentences, no trading
// jargon. And honest: the guard can't stop a trade at the broker, so nothing
// here may say or imply that it does.

/** The three things the guard does, in order. */
export const GUARD_PARTS = [
  { title: "Watches your losses", body: "It counts how many trades you lose." },
  { title: "Spots risky trades", body: "It sees when you trade bigger or faster than usual." },
  { title: "Gives you a break", body: "One sign: we tell you. Both together: you take a break." },
] as const;

/** At most two decimals, without trailing zeros. */
function tidy(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function describeSignal(signal: GuardSignal): string {
  switch (signal.kind) {
    case "loss_streak":
      return signal.losses === 1 ? "You just lost a trade." : `You lost ${signal.losses} trades in a row.`;
    case "daily_loss":
      return `You lost ${tidy(signal.lossPct)}% of your money today.`;
    case "big_size":
      return `This trade is ${tidy(signal.times)} times your usual size.`;
    case "stacked_size":
      return `Your ${signal.trades} open trades add up to ${tidy(signal.times)} times your usual size.`;
    case "big_risk":
      return `You could lose ${tidy(signal.riskPct)}% of your money on this trade. It's usually about ${tidy(signal.usualPct)}%.`;
    case "during_break":
      return "You opened a trade during your break.";
    case "warnings_ignored":
      return `We already warned you ${signal.warnings} times today.`;
    case "quick_after_loss": {
      const minutes = Math.round(signal.minutes);
      if (minutes < 1) return "You traded again right after a loss.";
      return `You traded again ${minutes === 1 ? "1 minute" : `${minutes} minutes`} after a loss.`;
    }
    case "burst":
      return `You made ${signal.trades} trades in the last hour. You usually make about ${tidy(signal.usualPerHour)}.`;
  }
}

export function describeSignals(signals: GuardSignal[]): string {
  return signals.map(describeSignal).join(" ");
}

/** For small spaces: at most one line on how the day is going and one on this trade. */
export function describeBriefly(signals: GuardSignal[]): string {
  const isAboutToday = (s: GuardSignal) =>
    s.kind === "loss_streak" || s.kind === "daily_loss" || s.kind === "warnings_ignored";
  const picks = [signals.find(isAboutToday), signals.find((s) => !isAboutToday(s))];
  return describeSignals(picks.filter((s) => s !== undefined));
}

export const ACTION_TITLES: Record<GuardAction, string> = {
  none: "All good",
  warning: "Heads up",
  wait: "Take a short break",
  timeout: "Time for a break",
  lock: "That's it for today",
};

export const RESPONSE_LABELS: Record<GuardResponse, string> = {
  warning: "Just tell me",
  wait: "Give me a short break",
  timeout: "Give me my full break",
  lock: "Stop me for the day",
};

export const PLAN_BLOCKED_MESSAGE = "You're on a break. You can make new trade plans when it ends.";

export const BROKER_NOTE = "A break pauses new trade plans here. It can't stop trades in your broker's app.";

export const RULE_LABELS: Record<keyof GuardRules, string> = {
  enabled: "Guard on or off",
  maxLosses: "Losses in a row",
  maxDailyLossPct: "Most you can lose in a day",
  usualLots: "Usual trade size",
  sizeMultiplier: "When a trade is too big",
  minutesAfterLoss: "Wait after a loss",
  burstMultiplier: "Too many trades in an hour",
  lowResponse: "What happens after one sign",
  highResponse: "How long your break is",
  waitMinutes: "Short break",
  timeoutMinutes: "How long your break is",
  resetTime: "When your day starts",
  timezone: "Timezone",
};
