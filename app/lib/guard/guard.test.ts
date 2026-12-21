import { describe, expect, it } from "vitest";
import { computeBaseline, median } from "./baseline";
import { evaluateTrade, summariseDay, type GuardDecision } from "./engine";
import { describeSignals } from "./messages";
import { DEFAULT_RULES, parseRules, splitRuleChange } from "./rules";
import { tradingDay } from "./tradingDay";
import type { ActiveCooldown, GuardRules, GuardTrade } from "./types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 16, 10, 0);
const TODAY = tradingDay(NOW, "00:00", "UTC");

let nextId = 0;
function trade(over: Partial<GuardTrade> = {}): GuardTrade {
  return {
    id: `t${nextId++}`,
    symbol: "EUR/USD",
    side: "buy",
    lots: 0.5,
    openedAt: NOW,
    closedAt: null,
    profit: null,
    riskAmount: 50,
    ...over,
  };
}
const closed = (openedAt: number, closedAt: number, profit: number, over: Partial<GuardTrade> = {}) =>
  trade({ openedAt, closedAt, profit, ...over });

/** 30 calm trades over the last two weeks: about one an hour, half a lot each. */
function calmHistory(): GuardTrade[] {
  return Array.from({ length: 30 }, (_, i) => {
    const at = TODAY.start - (Math.floor(i / 3) + 1) * DAY + (9 + (i % 3) * 2) * HOUR;
    return closed(at, at + 40 * MIN, i % 5 < 3 ? 60 : -45);
  });
}

/** Feeds trades through one at a time, the way the live guard would. */
function player(rules: GuardRules = DEFAULT_RULES, history = calmHistory(), startBalance = 10_000) {
  const today: GuardTrade[] = [];
  let cooldown: ActiveCooldown | null = null;
  let earlierWarnings = 0;
  const baseline = computeBaseline(history, rules, TODAY.start, startBalance);

  function step(t: GuardTrade, moment: "open" | "close", now: number): GuardDecision {
    const decision = evaluateTrade({
      trades: [...history, ...today],
      trade: t,
      moment,
      baseline,
      rules,
      day: TODAY,
      startBalance,
      activeCooldown: cooldown && cooldown.endsAt > now ? cooldown : null,
      earlierWarnings,
      now,
    });
    if (moment === "open" && decision.action !== "none") earlierWarnings += 1;
    if (decision.cooldownEndsAt !== null && decision.action !== "none" && decision.action !== "warning") {
      cooldown = { level: decision.action, startsAt: now, endsAt: decision.cooldownEndsAt };
    }
    return decision;
  }

  return {
    open(at: number, lots: number, symbol = "EUR/USD") {
      const t = trade({ openedAt: at, lots, symbol });
      today.push(t);
      return { t, decision: step(t, "open", at) };
    },
    close(t: GuardTrade, at: number, profit: number) {
      t.closedAt = at;
      t.profit = profit;
      return step(t, "close", at);
    },
    cooldown: () => cooldown,
  };
}

const kinds = (d: GuardDecision) => d.signals.map((s) => s.kind);

describe("trading day", () => {
  it("starts at the trader's reset time in their timezone", () => {
    // 10:00 UTC is 12:00 in Johannesburg, so a 17:00 reset was yesterday.
    expect(tradingDay(NOW, "17:00", "Africa/Johannesburg")).toEqual({
      start: Date.UTC(2026, 11, 15, 15, 0),
      end: Date.UTC(2026, 11, 16, 15, 0),
    });
  });

  it("begins a new day exactly at the reset time", () => {
    const reset = Date.UTC(2026, 11, 16, 0, 0);
    expect(tradingDay(reset, "00:00", "UTC").start).toBe(reset);
    expect(tradingDay(reset - 1, "00:00", "UTC").end).toBe(reset);
  });

  it("is 23 or 25 hours long when the clocks change", () => {
    const length = (at: number) => {
      const d = tradingDay(at, "00:00", "America/New_York");
      return (d.end - d.start) / HOUR;
    };
    expect(length(Date.UTC(2026, 2, 8, 17))).toBe(23);
    expect(length(Date.UTC(2026, 10, 1, 17))).toBe(25);
  });

  it("copes with a reset time the clocks skip over", () => {
    // 02:30 doesn't exist in New York on 8 March 2026.
    const before = tradingDay(Date.UTC(2026, 2, 8, 5), "02:30", "America/New_York");
    const after = tradingDay(Date.UTC(2026, 2, 8, 12), "02:30", "America/New_York");
    expect(before.end).toBe(after.start);
    expect(after.start).toBe(Date.UTC(2026, 2, 8, 7, 30));
  });
});

describe("baseline", () => {
  it("finds the middle value", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it("uses the trader's own figure until there are 20 finished trades", () => {
    const rules = { ...DEFAULT_RULES, usualLots: 0.1 };
    const at19 = computeBaseline(calmHistory().slice(0, 19), rules, TODAY.start, 10_000);
    expect(at19).toMatchObject({ trusted: false, medianLots: 0.1, sampleSize: 19 });
    const at20 = computeBaseline(calmHistory().slice(0, 20), rules, TODAY.start, 10_000);
    expect(at20).toMatchObject({ trusted: true, medianLots: 0.5, sampleSize: 20 });
  });

  it("ignores today's trades, so a bad day can't become the new normal", () => {
    const big = Array.from({ length: 40 }, (_, i) => closed(TODAY.start + i * MIN, TODAY.start + (i + 1) * MIN, -10, { lots: 9 }));
    const b = computeBaseline([...calmHistory(), ...big], DEFAULT_RULES, TODAY.start, 10_000);
    expect(b).toMatchObject({ medianLots: 0.5, sampleSize: 30, tradesPerHour: 1, medianRiskPct: 0.5 });
  });

  it("compares size within an instrument once it has 10 trades", () => {
    const history = calmHistory().map((t, i) => (i < 10 ? { ...t, symbol: "XAU/USD", lots: 0.1 } : t));
    const b = computeBaseline(history, DEFAULT_RULES, TODAY.start, 10_000);
    expect(b.medianLotsBySymbol).toEqual({ "XAU/USD": 0.1, "EUR/USD": 0.5 });
    // 0.2 lots is small on EUR/USD but double the usual size on gold.
    expect(kinds(player(DEFAULT_RULES, history).open(NOW, 0.2, "XAU/USD").decision)).toEqual(["big_size"]);
  });

  it("leaves trades without a stop loss out of the risk figure", () => {
    const history = calmHistory().map((t) => ({ ...t, riskAmount: null }));
    expect(computeBaseline(history, DEFAULT_RULES, TODAY.start, 10_000).medianRiskPct).toBeNull();
  });
});

describe("loss streak and daily loss", () => {
  const day = (profits: number[], rules = DEFAULT_RULES) =>
    summariseDay(
      profits.map((p, i) => closed(TODAY.start + i * HOUR, TODAY.start + i * HOUR + MIN, p)),
      rules,
      TODAY,
      10_000
    );

  it("is at risk at the limit, not before", () => {
    expect(day([-10, -10]).atRisk).toBe(false);
    expect(day([-10, -10, -10]).atRisk).toBe(true);
  });

  it("a win resets the streak and a break-even trade doesn't", () => {
    expect(day([-10, -10, 5, -10]).lossesInARow).toBe(1);
    expect(day([-10, -10, 0, -10]).lossesInARow).toBe(3);
  });

  it("flags the daily limit exactly at 3%, after counting wins", () => {
    expect(day([-299.99]).atRisk).toBe(false);
    expect(day([-300]).signals[0]).toMatchObject({ kind: "daily_loss" });
    expect(day([-400, 200]).atRisk).toBe(false);
    // 0.1 + 0.2 style rounding must not let an exact limit slip through.
    expect(day([-100.1, 10, -100.2, -109.7]).signals.map((s) => s.kind)).toEqual(["daily_loss"]);
  });

  it("forgets yesterday's losses", () => {
    const yesterday = [1, 2, 3].map((i) => closed(TODAY.start - i * HOUR, TODAY.start - i * HOUR + MIN, -500));
    expect(summariseDay(yesterday, DEFAULT_RULES, TODAY, 10_000)).toMatchObject({ lossesInARow: 0, atRisk: false });
  });
});

describe("bigger and faster trades", () => {
  it("flags double the usual size, not just under", () => {
    expect(player().open(NOW, 0.99).decision.severity).toBe("none");
    expect(player().open(NOW, 1).decision).toMatchObject({ severity: "low", action: "warning", cooldownEndsAt: null });
  });

  it("flags a trade within 5 minutes of a loss, but not of a win", () => {
    const after = (gap: number, profit: number) => {
      const p = player();
      const { t } = p.open(NOW, 0.5);
      p.close(t, NOW + 60 * MIN, profit);
      return kinds(p.open(NOW + 60 * MIN + gap, 0.5).decision);
    };
    expect(after(5 * MIN, -20)).toEqual(["quick_after_loss"]);
    expect(after(5 * MIN + 1, -20)).toEqual([]);
    expect(after(MIN, 20)).toEqual([]);
  });

  it("flags too many trades in an hour", () => {
    const p = player();
    p.close(p.open(NOW, 0.5).t, NOW + 10 * MIN, 5);
    p.close(p.open(NOW + 20 * MIN, 0.5).t, NOW + 30 * MIN, 5);
    const third = p.open(NOW + 40 * MIN, 0.5);
    expect(kinds(third.decision)).toEqual(["burst"]);
    p.close(third.t, NOW + 50 * MIN, 5);
    // The first one has dropped out of the last hour by now, and so has the second.
    expect(kinds(p.open(NOW + 90 * MIN, 0.5).decision)).toEqual([]);
  });
});

describe("responses", () => {
  it("replays a revenge-trading day: none, low, high, then lock", () => {
    const p = player();
    const seen: string[] = [];
    let at = NOW;
    const note = (d: GuardDecision) => seen.push(`${d.severity}:${d.action}`);

    const first = p.open(at, 0.5);
    note(first.decision);
    note(p.close(first.t, (at += 15 * MIN), -40));

    const second = p.open((at += 2 * MIN), 1);
    note(second.decision);
    note(p.close(second.t, (at += 5 * MIN), -90));

    const third = p.open((at += MIN), 2);
    note(third.decision);
    const third_close = p.close(third.t, (at += 4 * MIN), -210);
    note(third_close);
    expect(third_close.cooldownEndsAt).toBe(at + 60 * MIN);
    expect(kinds(third_close)).toEqual(["loss_streak", "daily_loss", "big_size", "quick_after_loss", "burst"]);

    const fourth = p.open((at += MIN), 4);
    note(fourth.decision);

    expect(seen).toEqual([
      "none:none",
      "none:none",
      "low:warning",
      "none:none",
      "low:warning",
      "high:timeout",
      "high:lock",
    ]);
    expect(p.cooldown()).toMatchObject({ level: "lock", endsAt: TODAY.end });
  });

  it("a calm losing day is never treated as revenge trading", () => {
    const p = player();
    const severities: string[] = [];
    for (let i = 0; i < 5; i++) {
      const { t, decision } = p.open(NOW + i * 2 * HOUR, 0.5);
      severities.push(decision.severity, p.close(t, NOW + i * 2 * HOUR + HOUR, -20).severity);
    }
    expect(severities).not.toContain("high");
    expect(severities.filter((s) => s === "low")).toHaveLength(3);
  });

  it("never shortens or softens a pause", () => {
    const rules: GuardRules = { ...DEFAULT_RULES, lowResponse: "wait", highResponse: "timeout" };
    const history = calmHistory();
    const t = trade({ openedAt: NOW, lots: 5 });
    const decision = evaluateTrade({
      trades: [...history, t],
      trade: t,
      moment: "open",
      baseline: computeBaseline(history, rules, TODAY.start, 10_000),
      rules,
      day: TODAY,
      startBalance: 10_000,
      // This trade and the break began together, so it isn't trading through the break.
      activeCooldown: { level: "timeout", startsAt: NOW, endsAt: NOW + 50 * MIN },
      earlierWarnings: 0,
      now: NOW,
    });
    expect(decision).toMatchObject({ severity: "low", action: "timeout", cooldownEndsAt: NOW + 50 * MIN });
  });

  it("does nothing when switched off", () => {
    expect(player({ ...DEFAULT_RULES, enabled: false }).open(NOW, 50).decision.severity).toBe("none");
  });

  it("describes what happened in plain words", () => {
    const p = player();
    const { t } = p.open(NOW, 0.5);
    p.close(t, NOW + HOUR, -20);
    expect(describeSignals(p.open(NOW + HOUR + 2 * MIN, 1).decision.signals)).toBe(
      "This trade is 2 times your usual size. You traded again 2 minutes after a loss."
    );
  });
});

describe("changing the rules", () => {
  it("applies stricter changes now and holds back looser ones", () => {
    const change = splitRuleChange(DEFAULT_RULES, { ...DEFAULT_RULES, maxLosses: 2, maxDailyLossPct: 10, waitMinutes: 20 });
    expect(change.stricter).toEqual(["maxLosses", "waitMinutes"]);
    expect(change.looser).toEqual(["maxDailyLossPct"]);
    expect(change.applyNow).toEqual({ ...DEFAULT_RULES, maxLosses: 2, waitMinutes: 20 });
  });

  it.each([
    ["enabled", false],
    ["maxLosses", 4],
    ["maxDailyLossPct", 5],
    ["usualLots", 2],
    ["sizeMultiplier", 3],
    ["burstMultiplier", 5],
    ["minutesAfterLoss", 1],
    ["waitMinutes", 5],
    ["timeoutMinutes", 30],
    ["highResponse", "wait"],
    ["resetTime", "12:00"],
    ["timezone", "Asia/Tokyo"],
  ] as const)("makes loosening %s wait", (field, value) => {
    const change = splitRuleChange(DEFAULT_RULES, { ...DEFAULT_RULES, [field]: value });
    expect(change.looser).toEqual([field]);
    expect(change.applyNow).toEqual(DEFAULT_RULES);
  });

  it("turns away rules that don't make sense", () => {
    expect(parseRules(DEFAULT_RULES)).toEqual({ rules: DEFAULT_RULES });
    const bad: unknown[] = [
      null,
      { ...DEFAULT_RULES, maxLosses: 0 },
      { ...DEFAULT_RULES, maxLosses: 2.5 },
      { ...DEFAULT_RULES, maxDailyLossPct: "3" },
      { ...DEFAULT_RULES, usualLots: NaN },
      { ...DEFAULT_RULES, lowResponse: "lock" },
      { ...DEFAULT_RULES, lowResponse: "none" },
      { ...DEFAULT_RULES, timeoutMinutes: 5 },
      { ...DEFAULT_RULES, resetTime: "24:00" },
      { ...DEFAULT_RULES, timezone: "Mars/Olympus" },
    ];
    for (const rules of bad) expect(parseRules(rules)).toHaveProperty("error");
  });
});
