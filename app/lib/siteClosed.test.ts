import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { simulatorAllowed } from "@/app/lib/guard/simulator";
import { proxy } from "@/proxy";

const state = vi.hoisted(() => ({ session: null as null | { email: string; emailVerified: boolean }, broken: false }));
vi.mock("@/app/lib/auth/session", () => ({
  SESSION_COOKIE: "session",
  getSessionByToken: async () => {
    if (state.broken) throw new Error("database down");
    return state.session;
  },
}));

const APP_DIR = path.resolve(__dirname, "..");

/** Every page and API address in the app, read from the folders themselves. */
function allRoutes(kind: "page.tsx" | "route.ts"): string[] {
  return readdirSync(APP_DIR, { recursive: true })
    .map(String)
    .filter((file) => path.basename(file) === kind)
    .map((file) => {
      const parts = path.dirname(file).split(path.sep).filter((part) => part !== "." && !part.startsWith("("));
      return "/" + parts.join("/").replace("[slug]", "logical-trading");
    });
}

const visit = (route: string, method = "GET") =>
  proxy(
    new NextRequest(`https://fxinsites.com${route}`, { method, headers: { cookie: "session=anything" } })
  );
const passes = async (route: string, method = "GET") => (await visit(route, method)).headers.get("x-middleware-next") === "1";

async function open(routes: string[], method = "GET") {
  const results = await Promise.all(routes.map((route) => passes(route, method)));
  return routes.filter((_, i) => results[i]).sort();
}

describe("closed site", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    state.session = null;
    state.broken = false;
  });

  it("leaves only the public pages and the login pages open", async () => {
    expect(await open(allRoutes("page.tsx"))).toEqual([
      "/",
      "/blog",
      "/blog/logical-trading",
      "/contact",
      "/forgot-password",
      "/login",
      "/privacy",
      "/reset-password",
      "/terms",
    ]);
  });

  it("closes every API except logging in, resetting a password and Paystack's own notifications", async () => {
    const routes = allRoutes("route.ts");
    expect(routes.length).toBeGreaterThan(20);
    expect(await open(routes, "POST")).toEqual([
      "/api/auth/google",
      "/api/auth/google/callback",
      "/api/auth/login",
      "/api/auth/reset-password/confirm",
      "/api/auth/reset-password/request",
      "/api/billing/webhook",
    ]);
    expect((await visit("/api/auth/signup", "POST")).status).toBe(503);
  });

  it("sends visitors of closed pages to the homepage", async () => {
    const res = await visit("/signup");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://fxinsites.com/");
  });

  it("opens only while developing, and stays closed once built", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await passes("/planner")).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(await passes("/planner")).toBe(false);
    expect(await passes("/guard/simulator")).toBe(false);
  });

  it("opens the app only for logged-in people on the private list", async () => {
    vi.stubEnv("PREMIUM_ACCESS_EMAILS", "owner@example.com");
    const enters = async (email: string, emailVerified: boolean) => {
      state.session = { email, emailVerified };
      return [await passes("/dashboard"), await passes("/api/plan", "POST")];
    };
    expect(await enters("owner@example.com", true)).toEqual([true, true]);
    expect((await visit("/login")).headers.get("location")).toBe("https://fxinsites.com/home");
    expect(await enters("owner@example.com", false)).toEqual([false, false]);
    expect(await enters("stranger@example.com", true)).toEqual([false, false]);
    vi.stubEnv("PREMIUM_ACCESS_EMAILS", "");
    expect(await enters("owner@example.com", true)).toEqual([false, false]);
  });

  it("stays closed when the login can't be checked", async () => {
    vi.stubEnv("PREMIUM_ACCESS_EMAILS", "owner@example.com");
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.broken = true;
    expect(await passes("/dashboard")).toBe(false);
    expect(await passes("/login")).toBe(true);
  });

  it("allows pretend trades only in development with a database on this computer", () => {
    const allowed = (env: string, url: string) => {
      vi.stubEnv("NODE_ENV", env);
      vi.stubEnv("DATABASE_URL", url);
      return simulatorAllowed();
    };
    expect(allowed("development", "postgres://a:b@127.0.0.1:5545/postgres")).toBe(true);
    expect(allowed("development", "postgres://a:b@db.example.com:6543/postgres")).toBe(false);
    expect(allowed("production", "postgres://a:b@127.0.0.1:5545/postgres")).toBe(false);
  });
});
