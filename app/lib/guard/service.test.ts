import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_RULES } from "./rules";
import { GUARD_TABLES_SQL } from "./schema";
import {
  cancelPendingRules,
  deleteAccount,
  getActiveCooldown,
  getGuardStatus,
  getOrCreateAccount,
  importHistory,
  listEvents,
  loadRules,
  processTrade,
  saveRules,
  type GuardAccount,
  type Run,
} from "./service";
import type { GuardTrade, TradeMoment } from "./types";

// Runs the exact SQL the app uses against a real Postgres engine.
let db: PGlite;
let run: Run;
let user: string;
let account: GuardAccount;

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const NOW = Date.UTC(2026, 11, 16, 10, 0);
const MIDNIGHT = Date.UTC(2026, 11, 17);

beforeAll(async () => {
  db = new PGlite();
  run = async (text, params = []) => (await db.query(text, params)).rows;
  await db.exec("CREATE TABLE users (id UUID PRIMARY KEY);");
  await db.exec(GUARD_TABLES_SQL);
  // The app runs this on every cold start, so a second run must be harmless.
  await db.exec(GUARD_TABLES_SQL);
});
afterAll(() => db.close());

async function newUser() {
  const id = randomUUID();
  await run("INSERT INTO users (id) VALUES ($1)", [id]);
  return id;
}

beforeEach(async () => {
  user = await newUser();
  account = await getOrCreateAccount(run, user, "simulator", 10_000, NOW);
});

const trade = (id: string, openedAt: number, lots = 0.5): GuardTrade => ({
  id,
  symbol: "EUR/USD",
  side: "buy",
  lots,
  openedAt,
  closedAt: null,
  profit: null,
  riskAmount: null,
});

const send = (t: GuardTrade, moment: TradeMoment, now: number) =>
  db.transaction((tx) =>
    processTrade(async (text, params = []) => (await tx.query(text, params)).rows, {
      userId: user,
      accountId: account.id,
      trade: t,
      moment,
      now,
    })
  );

async function lose(id: string, openedAt: number, lots: number, amount: number) {
  const t = trade(id, openedAt, lots);
  await send(t, "open", openedAt);
  return send({ ...t, closedAt: openedAt + MIN, profit: -amount }, "close", openedAt + MIN);
}

describe("processing trades", () => {
  beforeEach(() => saveRules(run, user, DEFAULT_RULES, NOW - DAY));

  it("takes a revenge-trading day all the way to a lock", async () => {
    await lose("a", NOW, 0.5, 40);
    await lose("b", NOW + 2 * MIN, 1, 90);
    const third = await lose("c", NOW + 4 * MIN, 2, 210);
    expect(third).toMatchObject({ event: { severity: "high", action: "timeout" }, moreSerious: true });

    const fourth = await send(trade("d", NOW + 6 * MIN, 4), "open", NOW + 6 * MIN);
    expect(fourth).toMatchObject({ event: { action: "lock", rulesVersion: 1 }, cooldownEndsAt: MIDNIGHT });

    expect(await getActiveCooldown(run, user, NOW + 7 * MIN)).toMatchObject({ level: "lock", endsAt: MIDNIGHT });
    expect(await getActiveCooldown(run, user, MIDNIGHT)).toBeNull();
    expect((await listEvents(run, user, 10)).map((e) => e.action)).toEqual(["lock", "timeout", "warning", "warning"]);
    expect(await getGuardStatus(run, user, NOW + 7 * MIN)).toMatchObject({
      today: { lossesInARow: 3, closedTrades: 3, atRisk: true },
      latestEvent: { action: "lock" },
    });
  });

  it("counts a trade that arrives twice only once", async () => {
    await lose("a", NOW, 0.5, 40);
    await lose("a", NOW, 0.5, 40);
    await lose("a", NOW, 0.5, 40);
    const status = await getGuardStatus(run, user, NOW + 5 * MIN);
    expect(status.today).toMatchObject({ lossesInARow: 1, closedTrades: 1 });
  });

  it("lets trades that arrive together see each other", async () => {
    const trades = ["a", "b", "c"].map((id, i) => ({
      ...trade(id, NOW + i * 20 * MIN),
      closedAt: NOW + i * 20 * MIN + 10 * MIN,
      profit: -10,
    }));
    const results = await Promise.all(trades.map((t) => send(t, "close", NOW + 60 * MIN)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("only calls something more serious when it goes up a level", async () => {
    const first = await send(trade("a", NOW, 2), "open", NOW);
    const second = await send(trade("b", NOW + MIN, 2), "open", NOW + MIN);
    expect([first?.moreSerious, second?.moreSerious]).toEqual([true, false]);
  });

  it("learns from imported history without reacting to it", async () => {
    const history = Array.from({ length: 30 }, (_, i) => ({
      ...trade(`h${i}`, NOW - (i + 2) * DAY, 2),
      closedAt: NOW - (i + 2) * DAY + MIN,
      profit: -100,
    }));
    await importHistory(run, account.id, history);
    expect(await listEvents(run, user, 10)).toEqual([]);
    // 2 lots is this trader's normal, so the same trade that would have been flagged isn't.
    expect(await send(trade("a", NOW, 2), "open", NOW)).toBeNull();
    // The day started with 10,000 less the 3,000 already lost.
    await lose("b", NOW + 20 * MIN, 2, 140);
    expect((await getGuardStatus(run, user, NOW + 30 * MIN)).today?.lossPct).toBeCloseTo(2);
  });
});

describe("keeping people's data apart", () => {
  it("won't touch someone else's account", async () => {
    const stranger = await newUser();
    await expect(
      processTrade(run, { userId: stranger, accountId: account.id, trade: trade("x", NOW), moment: "open", now: NOW })
    ).rejects.toThrow("not found");
  });

  it("shows only your own events, rules and pauses", async () => {
    await saveRules(run, user, { ...DEFAULT_RULES, lowResponse: "wait" }, NOW - DAY);
    await send(trade("a", NOW, 5), "open", NOW);
    expect(await getActiveCooldown(run, user, NOW + 1)).not.toBeNull();
    const stranger = await newUser();
    expect(await getGuardStatus(run, stranger, NOW + 1)).toMatchObject({
      rules: null,
      cooldown: null,
      latestEvent: null,
      today: null,
    });
  });

  it("clears everything with the account, and with the user", async () => {
    const counts = async () => {
      const [r] = (await run(
        `SELECT (SELECT COUNT(*) FROM guard_trades WHERE account_id = $1)
              + (SELECT COUNT(*) FROM guard_events WHERE user_id = $2)
              + (SELECT COUNT(*) FROM guard_cooldowns WHERE user_id = $2) AS left,
                (SELECT COUNT(*) FROM guard_rules WHERE user_id = $2) AS rules`,
        [account.id, user]
      )) as { left: string; rules: string }[];
      return [Number(r.left), Number(r.rules)];
    };
    await saveRules(run, user, { ...DEFAULT_RULES, lowResponse: "wait" }, NOW - DAY);
    await send(trade("a", NOW, 5), "open", NOW);
    expect(await counts()).toEqual([3, 1]);
    await deleteAccount(run, user, "simulator");
    expect(await counts()).toEqual([0, 1]);
    await run("DELETE FROM users WHERE id = $1", [user]);
    expect(await counts()).toEqual([0, 0]);
  });

  it("switches on row level security for every guard table", async () => {
    const rows = (await run(
      "SELECT relname, relrowsecurity FROM pg_class WHERE relkind = 'r' AND relname LIKE 'guard_%'"
    )) as { relrowsecurity: boolean }[];
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });
});

describe("saving rules", () => {
  it("applies stricter changes now and looser ones at the next reset", async () => {
    await saveRules(run, user, DEFAULT_RULES, NOW);
    await saveRules(run, user, { ...DEFAULT_RULES, maxLosses: 2, maxDailyLossPct: 10 }, NOW + MIN);

    const today = await loadRules(run, user, NOW + 2 * MIN);
    expect(today.current).toMatchObject({ version: 2, rules: { maxLosses: 2, maxDailyLossPct: 3 } });
    expect(today.pending).toMatchObject({ effectiveAt: MIDNIGHT, rules: { maxLosses: 2, maxDailyLossPct: 10 } });

    const tomorrow = await loadRules(run, user, MIDNIGHT);
    expect(tomorrow.current).toMatchObject({ version: 3, rules: { maxDailyLossPct: 10 } });
    expect(tomorrow.pending).toBeNull();
  });

  it("can't use a new reset time to loosen the rules early", async () => {
    await saveRules(run, user, DEFAULT_RULES, NOW);
    await saveRules(run, user, { ...DEFAULT_RULES, resetTime: "10:05" }, NOW + MIN);
    await saveRules(run, user, { ...DEFAULT_RULES, resetTime: "10:05", maxLosses: 20 }, NOW + 2 * MIN);
    const later = await loadRules(run, user, NOW + 10 * MIN);
    expect(later.current?.rules).toEqual(DEFAULT_RULES);
    expect(later.pending?.effectiveAt).toBe(MIDNIGHT);
  });

  it("cancels a waiting change", async () => {
    await saveRules(run, user, DEFAULT_RULES, NOW);
    await saveRules(run, user, { ...DEFAULT_RULES, enabled: false }, NOW + MIN);
    await cancelPendingRules(run, user, NOW + 2 * MIN);
    const tomorrow = await loadRules(run, user, MIDNIGHT + 1);
    expect(tomorrow.current?.rules.enabled).toBe(true);
    expect(tomorrow.pending).toBeNull();
  });
});
