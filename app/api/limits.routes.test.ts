import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { DEFAULT_RULES } from "@/app/lib/guard/rules";
import { GUARD_TABLES_SQL } from "@/app/lib/guard/schema";
import { getOrCreateAccount, processTrade, saveRules } from "@/app/lib/guard/service";
import { AI_OFF_COLUMN_SQL, USAGE_TABLE_SQL } from "@/app/lib/usageSchema";
import { RATE_LIMITS_TABLE_SQL } from "@/app/lib/rateLimitSchema";
import { aiDailyTotal, DEFAULT_AI_DAILY_TOTAL, MAX_AI_FAILURES_PER_DAY, MAX_PLAN_TOKENS, MAX_STRATEGY_TOKENS } from "@/app/lib/aiLimits";
import { PLAN_LIMITS, usageDay } from "@/app/lib/planLimits";

// Runs the real route handlers with the real usage SQL on a real Postgres
// engine. Only the login lookup, the AI call, and the database connection are
// stand-ins.
const USER = "00000000-0000-0000-0000-0000000000aa";

const state = vi.hoisted(() => ({
  db: null as import("@electric-sql/pglite").PGlite | null,
  session: null as null | {
    id: string;
    email: string;
    plan: string | null;
    subscriptionStatus: string | null;
  },
  aiShouldFail: false,
  aiCalls: 0,
  lastMaxTokens: undefined as number | undefined,
  brokenTable: null as string | null,
  ipCounter: 0,
}));

vi.mock("@/app/lib/db", () => ({
  query: async (text: string, params: unknown[] = []) => {
    if (state.brokenTable && text.includes(state.brokenTable)) throw new Error("database down");
    return (await state.db!.query(text, params)).rows;
  },
}));
vi.mock("@/app/lib/auth/session", () => ({ getSession: async () => state.session }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => "mock-model" }));
vi.mock("ai", () => ({
  generateObject: async (options: { maxOutputTokens?: number }) => {
    state.aiCalls += 1;
    state.lastMaxTokens = options.maxOutputTokens;
    if (state.aiShouldFail) throw new Error("model unavailable");
    return { object: { instrument: "EUR/USD" } };
  },
}));

import { POST as planPost } from "@/app/api/plan/route";
import { POST as interpretPost } from "@/app/api/backtest/interpret/route";
import { DELETE as limitsDelete, GET as limitsGet, POST as limitsPost } from "@/app/api/limits/route";
import { GET as candlesGet } from "@/app/api/candles/route";

// A fresh "IP" per request keeps the per-IP rate limiter out of the way.
function req(url: string, init?: { method?: string; body?: unknown; ip?: string }) {
  state.ipCounter += 1;
  return new NextRequest(`http://localhost${url}`, {
    method: init?.method ?? "GET",
    headers: { "x-forwarded-for": init?.ip ?? `10.0.0.${state.ipCounter}`, "content-type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
}

const asUser = (plan: string | null, subscriptionStatus: string | null) => {
  state.session = { id: USER, email: "t@example.com", plan, subscriptionStatus };
};

async function usedCount(metric: string): Promise<number> {
  const res = await state.db!.query<{ count: number }>(
    "SELECT count FROM usage_counts WHERE user_id = $1 AND metric = $2",
    [USER, metric]
  );
  return res.rows[0]?.count ?? 0;
}

beforeAll(async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.TWELVE_DATA_API_KEY = "test-key";
  state.db = new PGlite();
  await state.db.exec(`CREATE TABLE users (id UUID PRIMARY KEY);`);
  await state.db.exec(USAGE_TABLE_SQL);
  await state.db.exec(AI_OFF_COLUMN_SQL);
  await state.db.exec(RATE_LIMITS_TABLE_SQL);
  await state.db.exec(GUARD_TABLES_SQL);
  await state.db.query("INSERT INTO users (id) VALUES ($1)", [USER]);
});

beforeEach(async () => {
  await state.db!.exec("DELETE FROM usage_counts; DELETE FROM rate_limits; UPDATE users SET ai_off = FALSE;");
  state.brokenTable = null;
  vi.unstubAllEnvs();
  state.aiShouldFail = false;
  state.aiCalls = 0;
  state.session = null;
});

describe("POST /api/plan", () => {
  const plan = () => req("/api/plan", { method: "POST", body: { idea: "buy EUR/USD" } });

  it("lets a Free user make 5 AI plans, then refuses the 6th without calling the AI", async () => {
    asUser(null, null);
    for (let i = 0; i < 5; i++) expect((await planPost(plan())).status).toBe(200);
    expect(state.aiCalls).toBe(5);

    const sixth = await planPost(plan());
    expect(sixth.status).toBe(403);
    const body = await sixth.json();
    expect(body.code).toBe("limit_reached");
    expect(body.error).toContain("Free plan");
    expect(state.aiCalls).toBe(5);
  });

  it("refuses a plan during a Behaviour Guard break, without using one up", async () => {
    asUser(null, null);
    const run = async <T>(text: string, params: unknown[] = []) =>
      (await state.db!.query<T>(text, params)).rows;
    const now = Date.now();
    await saveRules(run, USER, { ...DEFAULT_RULES, lowResponse: "timeout" }, now);
    const account = await getOrCreateAccount(run, USER, "simulator", 10_000, now);
    const tooBig = {
      id: "big",
      symbol: "EUR/USD",
      side: "buy" as const,
      lots: DEFAULT_RULES.usualLots * 4,
      openedAt: now,
      closedAt: null,
      profit: null,
      riskAmount: null,
    };
    await processTrade(run, { userId: USER, accountId: account.id, trade: tooBig, moment: "open", now });

    const res = await planPost(plan());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("cooling_off");
    expect(state.aiCalls).toBe(0);
    expect(await usedCount("aiPlans")).toBe(0);

    await state.db!.exec("DELETE FROM guard_cooldowns");
    expect((await planPost(plan())).status).toBe(200);
  });

  it("accepts a chart picture but not a web address or another file type", async () => {
    asUser(null, null);
    const send = (image: unknown) =>
      planPost(req("/api/plan", { method: "POST", body: { idea: "buy EUR/USD", image } }));
    for (const data of ["https://example.com/huge.png", "http://127.0.0.1/x", "data:image/png;base64,aGk=", ""]) {
      expect((await send({ data, mediaType: "image/png" })).status).toBe(400);
    }
    expect((await send({ data: "aGk=", mediaType: "image/svg+xml" })).status).toBe(400);
    expect(state.aiCalls).toBe(0);
    expect((await send({ data: "aGk=", mediaType: "image/png" })).status).toBe(200);
  });

  it("gives a plan back when the AI call fails, so a failure doesn't cost the person one", async () => {
    asUser(null, null);
    state.aiShouldFail = true;
    expect((await planPost(plan())).status).toBe(500);
    expect(await usedCount("aiPlans")).toBe(0);
  });

  it("stops Basic at its monthly cap and leaves Premium unlimited", async () => {
    asUser("basic", "active");
    const oneLeft = PLAN_LIMITS.basic.aiPlans! - 1;
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', $2, $3)", [USER, currentPeriod(), oneLeft]);
    expect((await planPost(plan())).status).toBe(200);
    expect((await planPost(plan())).status).toBe(403);
    // The plan the month refused must not stay counted against today.
    expect(await usedCount("aiPlansDaily")).toBe(1);

    await state.db!.exec("DELETE FROM usage_counts");
    asUser("premium", "active");
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', $2, 100000)", [USER, currentPeriod()]);
    expect((await planPost(plan())).status).toBe(200);
  });

  it("stops Basic at its daily cap without calling the AI or touching the month", async () => {
    asUser("basic", "active");
    const perDay = PLAN_LIMITS.basic.aiPlansPerDay!;
    for (let i = 0; i < perDay; i++) expect((await planPost(plan())).status).toBe(200);

    const refused = await planPost(plan());
    expect(refused.status).toBe(403);
    const body = await refused.json();
    expect(body.code).toBe("limit_reached");
    expect(body.error).toContain("for today");
    expect(state.aiCalls).toBe(perDay);
    expect(await usedCount("aiPlans")).toBe(perDay);
    expect(await usedCount("aiPlansDaily")).toBe(perDay);
  });

  it("opens the daily cap again on a new day and clears the old day's count", async () => {
    asUser("basic", "active");
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlansDaily', '2020-01-01', $2)", [
      USER,
      PLAN_LIMITS.basic.aiPlansPerDay,
    ]);
    expect((await planPost(plan())).status).toBe(200);
    const rows = await state.db!.query<{ period: string; count: number }>(
      "SELECT period, count FROM usage_counts WHERE user_id = $1 AND metric = 'aiPlansDaily'",
      [USER]
    );
    expect(rows.rows).toEqual([{ period: usageDay(), count: 1 }]);
  });

  it("gives today's plan back too when the AI call fails", async () => {
    asUser("basic", "active");
    state.aiShouldFail = true;
    expect((await planPost(plan())).status).toBe(500);
    expect(await usedCount("aiPlans")).toBe(0);
    expect(await usedCount("aiPlansDaily")).toBe(0);
  });

  it("has no daily cap on Free or Premium", async () => {
    asUser("premium", "active");
    for (let i = 0; i < PLAN_LIMITS.basic.aiPlansPerDay! + 2; i++) {
      expect((await planPost(plan())).status).toBe(200);
    }
    expect(PLAN_LIMITS.free.aiPlansPerDay).toBeNull();
    expect(PLAN_LIMITS.premium.aiPlansPerDay).toBeNull();
    expect(await usedCount("aiPlansDaily")).toBe(0);
  });

  it("treats a cancelled subscription as Free", async () => {
    asUser("premium", "cancelled");
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', $2, 5)", [USER, currentPeriod()]);
    expect((await planPost(plan())).status).toBe(403);
  });

  it("requires login", async () => {
    expect((await planPost(plan())).status).toBe(401);
  });
});

describe("/api/limits", () => {
  it("counts 3 backtest runs for Free, then refuses", async () => {
    asUser(null, null);
    const run = () => limitsPost(req("/api/limits", { method: "POST", body: { metric: "backtestRuns" } }));
    expect((await run()).status).toBe(200);
    expect((await run()).status).toBe(200);
    expect((await run()).status).toBe(200);
    const fourth = await run();
    expect(fourth.status).toBe(403);
    expect((await fourth.json()).code).toBe("limit_reached");
  });

  it("won't let the browser spend AI plans directly", async () => {
    asUser(null, null);
    const res = await limitsPost(req("/api/limits", { method: "POST", body: { metric: "aiPlans" } }));
    expect(res.status).toBe(400);
    expect(await usedCount("aiPlans")).toBe(0);
  });

  it("reports the plan, limits, and usage", async () => {
    asUser("basic", "active");
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', $2, 7)", [USER, currentPeriod()]);
    const body = await (await limitsGet(req("/api/limits"))).json();
    expect(body.tier).toBe("basic");
    expect(body.limits.aiPlans).toBe(PLAN_LIMITS.basic.aiPlans);
    expect(body.usage.aiPlans).toBe(7);
    expect(body.limits.aiPlansPerDay).toBe(PLAN_LIMITS.basic.aiPlansPerDay);
    expect(body.usage.aiPlansToday).toBe(0);
    expect(body.usage.backtestRuns).toBe(0);
  });

  it("requires login", async () => {
    expect((await limitsGet(req("/api/limits"))).status).toBe(401);
    expect((await limitsPost(req("/api/limits", { method: "POST", body: { metric: "backtestRuns" } }))).status).toBe(401);
  });
});

describe("DELETE /api/limits (refunding a backtest run that found nothing)", () => {
  const spend = () => limitsPost(req("/api/limits", { method: "POST", body: { metric: "backtestRuns" } }));
  const refund = (metric = "backtestRuns") => limitsDelete(req("/api/limits", { method: "DELETE", body: { metric } }));

  it("gives a run back", async () => {
    asUser(null, null);
    await spend();
    await spend();
    expect(await usedCount("backtestRuns")).toBe(2);
    expect((await refund()).status).toBe(200);
    expect(await usedCount("backtestRuns")).toBe(1);
  });

  it("never takes the count below zero", async () => {
    asUser(null, null);
    expect((await refund()).status).toBe(200);
    expect(await usedCount("backtestRuns")).toBe(0);
  });

  it("only backtest runs can be given back, never AI plans", async () => {
    asUser(null, null);
    await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', $2, 4)", [USER, currentPeriod()]);
    expect((await refund("aiPlans")).status).toBe(400);
    expect(await usedCount("aiPlans")).toBe(4);
  });

  it("requires login", async () => {
    state.session = null;
    expect((await refund()).status).toBe(401);
  });

  it("is capped, so it can't be used to dodge the monthly limit", async () => {
    asUser(null, null);
    // Three refunds were already used above; the cap is six per window.
    for (let i = 0; i < 3; i++) expect((await refund()).status).toBe(200);
    expect((await refund()).status).toBe(429);
  });
});

describe("GET /api/candles history depth", () => {
  it("refuses more history than the plan includes", async () => {
    asUser(null, null);
    const res = await candlesGet(req("/api/candles?symbol=EUR/USD&days=365"));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain("3 months");

    asUser("basic", "active");
    expect((await candlesGet(req("/api/candles?symbol=EUR/USD&days=730"))).status).toBe(403);
  });

  it("lets a plan fetch up to its own depth", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ values: [{ datetime: "2026-10-01", open: "1", high: "2", low: "1", close: "1.5" }] }))
    );
    asUser(null, null);
    expect((await candlesGet(req("/api/candles?symbol=EUR/USD&days=90"))).status).toBe(200);
    asUser("premium", "active");
    expect((await candlesGet(req("/api/candles?symbol=EUR/USD&days=730"))).status).toBe(200);
    fetchSpy.mockRestore();
  });
});

function currentPeriod() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

describe.each([
  {
    name: "/api/plan",
    metric: "aiPlans",
    perIp: 10,
    maxTokens: MAX_PLAN_TOKENS,
    send: (ip?: string) => planPost(req("/api/plan", { method: "POST", body: { idea: "buy EUR/USD" }, ip })),
  },
  {
    name: "/api/backtest/interpret",
    metric: "strategyReads",
    perIp: 20,
    maxTokens: MAX_STRATEGY_TOKENS,
    send: (ip?: string) =>
      interpretPost(req("/api/backtest/interpret", { method: "POST", body: { description: "buy breakouts" }, ip })),
  },
])("AI cost protection on $name", ({ metric, perIp, maxTokens, send }) => {
  beforeEach(() => {
    asUser("premium", "active");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("limits how long an answer can be", async () => {
    expect((await send()).status).toBe(200);
    expect(state.lastMaxTokens).toBe(maxTokens);
  });

  it("stops at once for everyone when AI_OFF is true", async () => {
    vi.stubEnv("AI_OFF", "true");
    const res = await send();
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("ai_paused");
    expect(state.aiCalls).toBe(0);
    expect(await usedCount(metric)).toBe(0);
  });

  it("stops for one person when their account is switched off", async () => {
    await state.db!.query("UPDATE users SET ai_off = TRUE WHERE id = $1", [USER]);
    const res = await send();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("ai_off");
    expect(state.aiCalls).toBe(0);
  });

  it("limits one address, using counts every server shares", async () => {
    for (let i = 0; i < perIp; i++) expect((await send("9.9.9.9")).status).toBe(200);
    expect((await send("9.9.9.9")).status).toBe(429);
    expect((await send("8.8.8.8")).status).toBe(200);
    const rows = await state.db!.query("SELECT 1 FROM rate_limits WHERE key LIKE '%9.9.9.9'");
    expect(rows.rows).toHaveLength(1);
  });

  it("stops at the site-wide daily total and gives the person's allowance back", async () => {
    vi.stubEnv("AI_DAILY_TOTAL", "2");
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const res = await send();
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("ai_daily_total");
    expect(state.aiCalls).toBe(2);
    expect(await usedCount(metric)).toBe(2);
  });

  it("holds the daily total when many requests arrive at once", async () => {
    vi.stubEnv("AI_DAILY_TOTAL", "3");
    const results = await Promise.all(Array.from({ length: 8 }, () => send()));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(state.aiCalls).toBe(3);
  });

  it("stops someone after too many failures, without charging their allowance", async () => {
    state.aiShouldFail = true;
    for (let i = 0; i < MAX_AI_FAILURES_PER_DAY; i++) expect((await send()).status).toBe(500);
    const res = await send();
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("too_many_failures");
    expect(state.aiCalls).toBe(MAX_AI_FAILURES_PER_DAY);
    expect(await usedCount(metric)).toBe(0);
  });

  it("refuses rather than guesses when the daily total can't be checked", async () => {
    state.brokenTable = "rate_limits";
    expect((await send()).status).toBe(503);
    expect(state.aiCalls).toBe(0);
    expect(await usedCount(metric)).toBe(0);
  });
});

describe("AI strategy readings", () => {
  it("stops each plan at its monthly limit without calling the AI", async () => {
    for (const tier of ["free", "basic", "premium"] as const) {
      await state.db!.exec("DELETE FROM usage_counts");
      state.aiCalls = 0;
      asUser(tier === "free" ? null : tier, tier === "free" ? null : "active");
      await state.db!.query("INSERT INTO usage_counts VALUES ($1, 'strategyReads', $2, $3)", [
        USER,
        currentPeriod(),
        PLAN_LIMITS[tier].strategyReads - 1,
      ]);
      const send = () =>
        interpretPost(req("/api/backtest/interpret", { method: "POST", body: { description: "buy breakouts" } }));
      expect((await send()).status).toBe(200);
      const refused = await send();
      expect(refused.status).toBe(403);
      expect((await refused.json()).code).toBe("limit_reached");
      expect(state.aiCalls).toBe(1);
    }
  });
});

describe("AI_DAILY_TOTAL", () => {
  it("falls back to the default when it's missing or mistyped", () => {
    for (const bad of [undefined, "", "  ", "lots", "-1", "1.5"]) {
      expect(aiDailyTotal(bad)).toBe(DEFAULT_AI_DAILY_TOTAL);
    }
    expect(aiDailyTotal("250")).toBe(250);
    expect(aiDailyTotal("0")).toBe(0);
  });
});
