import { beforeAll, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";

// Runs the app's real database setup on a real Postgres engine.
const state = vi.hoisted(() => ({ db: null as import("@electric-sql/pglite").PGlite | null }));

vi.mock("pg", () => ({
  Pool: class {
    on() {}
    async query(text: string, params?: unknown[]) {
      if (params) return state.db!.query(text, params);
      const results = await state.db!.exec(text);
      return results[results.length - 1];
    }
  },
}));

import { query } from "./db";

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://test@localhost:1/test");
  state.db = new PGlite();
});

describe("database setup", () => {
  it("leaves no table open to Supabase's public web API", async () => {
    const open = await query<{ relname: string }>(
      `SELECT relname FROM pg_class
       WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity`
    );
    expect(open.map((row) => row.relname)).toEqual([]);
  });

  it("stops an outside role from changing its own limits, while the app still can", async () => {
    const id = "00000000-0000-0000-0000-0000000000aa";
    await query("INSERT INTO users (id, email, username, created_at) VALUES ($1, 'a@b.c', 'a', 1)", [id]);
    await query("INSERT INTO usage_counts VALUES ($1, 'aiPlans', '2026-12', 5)", [id]);
    await state.db!.exec("CREATE ROLE anon; GRANT ALL ON ALL TABLES IN SCHEMA public TO anon; SET ROLE anon;");
    try {
      await state.db!.exec("UPDATE usage_counts SET count = 0; UPDATE users SET plan = 'premium', ai_off = FALSE;");
      expect((await state.db!.query("SELECT * FROM users")).rows).toHaveLength(0);
    } finally {
      await state.db!.exec("RESET ROLE");
    }
    expect((await query("SELECT count FROM usage_counts WHERE user_id = $1", [id]))[0].count).toBe(5);
    expect((await query("SELECT plan, ai_off FROM users WHERE id = $1", [id]))[0]).toEqual({ plan: null, ai_off: false });
  });
});
