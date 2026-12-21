import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_RULES } from "@/app/lib/guard/rules";
import { GUARD_TABLES_SQL } from "@/app/lib/guard/schema";
import { getActiveCooldown, getOrCreateAccount, importHistory, processTrade, saveRules } from "@/app/lib/guard/service";
import { normalHistory } from "@/app/lib/guard/simulator";
import type { GuardAction, GuardRules, GuardTrade } from "@/app/lib/guard/types";

// Whole trading days, played trade by trade through the real service and a real
// Postgres engine: people who are chasing losses in different ways, and people
// who are only having an ordinary day.
const USER = "00000000-0000-0000-0000-0000000000bb";
const DAY = Date.UTC(2026, 2, 10);
const MIN = 60_000;
const USUAL = 0.5;

let db: PGlite;
const run = async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec("CREATE TABLE users (id UUID PRIMARY KEY);");
  await db.exec(GUARD_TABLES_SQL);
});
beforeEach(async () => {
  await db.exec("DELETE FROM users");
  await run("INSERT INTO users (id) VALUES ($1)", [USER]);
});

interface Step {
  /** Minutes after midnight. */
  at: number;
  id: string;
  lots?: number;
  symbol?: string;
  risk?: number | null;
  /** Set to close the trade with this result. */
  profit?: number;
}

/** Plays a day and returns what the guard did at each step. */
async function play(steps: Step[], options: { rules?: Partial<GuardRules>; history?: GuardTrade[] } = {}) {
  const start = DAY - 60 * 24 * 60 * MIN;
  await saveRules(run, USER, { ...DEFAULT_RULES, ...options.rules }, start);
  const account = await getOrCreateAccount(run, USER, "simulator", 10_000, start);
  await importHistory(run, account.id, options.history ?? normalHistory(DAY, USUAL));

  const open = new Map<string, GuardTrade>();
  const results: { action: GuardAction; kinds: string[]; endsAt: number | null }[] = [];
  for (const step of steps) {
    const now = DAY + step.at * MIN;
    const closing = step.profit !== undefined;
    const trade: GuardTrade = closing
      ? { ...open.get(step.id)!, closedAt: now, profit: step.profit! }
      : {
          id: step.id,
          symbol: step.symbol ?? "EUR/USD",
          side: "buy",
          lots: step.lots ?? USUAL,
          openedAt: now,
          closedAt: null,
          profit: null,
          riskAmount: step.risk === undefined ? 50 : step.risk,
        };
    open.set(step.id, trade);
    const result = await processTrade(run, {
      userId: USER,
      accountId: account.id,
      trade,
      moment: closing ? "close" : "open",
      now,
    });
    results.push({
      action: result?.event.action ?? "none",
      kinds: result?.event.signals.map((s) => s.kind) ?? [],
      endsAt: result?.cooldownEndsAt ?? null,
    });
  }
  return results;
}

/** Three calm losses, then a big trade: always ends in a one hour break at minute 700. */
const INTO_A_BREAK: Step[] = [
  { at: 480, id: "a" },
  { at: 520, id: "a", profit: -50 },
  { at: 550, id: "b" },
  { at: 590, id: "b", profit: -50 },
  { at: 620, id: "c" },
  { at: 660, id: "c", profit: -50 },
  { at: 700, id: "d", lots: 1.5, risk: 150 },
];

describe("people chasing losses", () => {
  it("notices a normal-sized trade opened during a break", async () => {
    const day = await play([...INTO_A_BREAK, { at: 730, id: "e" }]);
    expect(day[6].action).toBe("timeout");
    expect(day[7]).toMatchObject({ action: "lock" });
    expect(day[7].kinds).toContain("during_break");
  });

  it("keeps showing what brought the break on, even after later losses", async () => {
    await play([...INTO_A_BREAK, { at: 730, id: "e" }, { at: 740, id: "e", profit: -50 }]);
    const current = await getActiveCooldown(run, USER, DAY + 750 * MIN);
    expect(current).toMatchObject({ level: "lock", startsAt: DAY + 730 * MIN, endsAt: DAY + 1440 * MIN });
    expect(current?.signals.map((s) => s.kind)).toContain("during_break");
  });

  it("sees through a big position split into normal-sized pieces", async () => {
    const day = await play([
      { at: 480, id: "a" },
      { at: 520, id: "a", profit: -50 },
      { at: 600, id: "b" },
      { at: 601, id: "c" },
    ]);
    expect(day[2].action).toBe("none");
    expect(day[3].kinds).toContain("stacked_size");
  });

  it("notices usual lots with far more money at risk", async () => {
    const day = await play([{ at: 600, id: "a", risk: 200 }]);
    expect(day[0].kinds).toEqual(["big_risk"]);
  });

  it("keeps a late-night lock on past midnight", async () => {
    const lateNight = [
      { at: 1200, id: "a" },
      { at: 1230, id: "a", profit: -50 },
      { at: 1260, id: "b" },
      { at: 1300, id: "b", profit: -50 },
      { at: 1330, id: "c" },
      { at: 1370, id: "c", profit: -50 },
      { at: 1435, id: "d", lots: 1.5, risk: 150 },
    ];
    const day = await play(lateNight, { rules: { highResponse: "lock" } });
    expect(day[6].action).toBe("lock");
    // Midnight is minute 1440, five minutes later.
    expect(day[6].endsAt).toBe(DAY + (1435 + DEFAULT_RULES.timeoutMinutes) * MIN);
  });

  it("stops only warning when the warnings keep being ignored on a losing day", async () => {
    // Small wins keep breaking the streak, so the loss limit is never reached.
    const steps: Step[] = [];
    for (let i = 0; i < 5; i++) {
      const at = 480 + i * 90;
      steps.push({ at, id: `big${i}`, lots: 1, risk: 100 }, { at: at + 30, id: `big${i}`, profit: i % 2 ? 5 : -60 });
    }
    const actions = (await play(steps)).filter((r) => r.action !== "none").map((r) => r.action);
    expect(actions[0]).toBe("warning");
    expect(actions).toContain("timeout");
  });

  it("doesn't let last week's revenge trades become the new normal", async () => {
    const calm = normalHistory(DAY - 10 * 24 * 60 * MIN, USUAL);
    await play([], { history: calm });
    const account = await getOrCreateAccount(run, USER, "simulator", 10_000, DAY);
    // Four bad days: three calm losses, then five huge trades.
    for (let d = 9; d >= 6; d--) {
      for (let i = 0; i < 8; i++) {
        const openedAt = DAY - d * 24 * 60 * MIN + (480 + i * 40) * MIN;
        const trade: GuardTrade = {
          id: `bad-${d}-${i}`,
          symbol: "EUR/USD",
          side: "buy",
          lots: i < 3 ? USUAL : 3,
          openedAt,
          closedAt: null,
          profit: null,
          riskAmount: null,
        };
        const common = { userId: USER, accountId: account.id };
        await processTrade(run, { ...common, trade, moment: "open", now: openedAt });
        const closedAt = openedAt + 20 * MIN;
        await processTrade(run, { ...common, trade: { ...trade, closedAt, profit: -30 }, moment: "close", now: closedAt });
      }
    }
    const next: GuardTrade = {
      id: "next", symbol: "EUR/USD", side: "buy", lots: 3, openedAt: DAY + 600 * MIN, closedAt: null, profit: null, riskAmount: null,
    };
    const result = await processTrade(run, { userId: USER, accountId: account.id, trade: next, moment: "open", now: next.openedAt });
    expect(result?.event.signals.map((s) => s.kind)).toContain("big_size");
  });
});

describe("people having an ordinary day", () => {
  it("stays quiet through a calm day of wins and losses", async () => {
    const day = await play([
      { at: 480, id: "a" },
      { at: 520, id: "a", profit: -50 },
      { at: 560, id: "b" },
      { at: 600, id: "b", profit: 80 },
      { at: 660, id: "c" },
      { at: 700, id: "c", profit: -50 },
    ]);
    expect(day.map((r) => r.action)).toEqual(Array(6).fill("none"));
  });

  it("doesn't mistake different lot sizes on a new instrument for a bigger bet", async () => {
    // 2 lots here risks the same $50 as 0.5 lots usually does.
    const day = await play([{ at: 600, id: "a", symbol: "US30", lots: 2, risk: 50 }]);
    expect(day[0].action).toBe("none");
  });

  it("leaves someone alone who always builds a position in pieces", async () => {
    const history = normalHistory(DAY, USUAL).flatMap((t) => [t, { ...t, id: `${t.id}-2`, openedAt: t.openedAt + MIN }]);
    const day = await play([{ at: 600, id: "a" }, { at: 601, id: "b" }], { history });
    expect(day.map((r) => r.action)).toEqual(["none", "none"]);
  });

  it("lets a naturally fast trader keep their own pace after a loss", async () => {
    // Usually waits 6 minutes between trades, so 4 minutes is nothing unusual, but 1 minute is.
    const history = normalHistory(DAY, USUAL).map((t, i) => {
      const openedAt = DAY - 24 * 60 * MIN + (480 + i * 8) * MIN;
      return { ...t, openedAt, closedAt: openedAt + 2 * MIN };
    });
    const day = await play(
      [
        { at: 600, id: "a" },
        { at: 602, id: "a", profit: -20 },
        { at: 605.5, id: "b" },
        { at: 607, id: "b", profit: -20 },
        { at: 608, id: "c" },
      ],
      { history }
    );
    expect(day.map((r) => r.action)).toEqual(["none", "none", "none", "none", "warning"]);
    expect(day[4].kinds).toEqual(["quick_after_loss"]);
  });

  it("only warns when a winning day has a few bigger trades", async () => {
    const steps: Step[] = [];
    for (let i = 0; i < 5; i++) {
      const at = 480 + i * 90;
      steps.push({ at, id: `w${i}`, lots: 1, risk: 100 }, { at: at + 30, id: `w${i}`, profit: 90 });
    }
    const actions = new Set((await play(steps)).map((r) => r.action));
    expect([...actions].sort()).toEqual(["none", "warning"]);
  });

  it("doesn't blame a trade opened before the break for closing at a loss during it", async () => {
    const day = await play([
      ...INTO_A_BREAK.slice(0, 6),
      { at: 690, id: "before" },
      { at: 700, id: "d", lots: 1.5, risk: 150 },
      { at: 720, id: "before", profit: -50 },
    ]);
    expect(day[8].action).toBe("timeout");
    expect(day[8].kinds).not.toContain("during_break");
  });
});
