import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { simulatorAllowed } from "@/app/lib/guard/simulator";
import { proxy } from "@/proxy";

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
const passes = (route: string, method = "GET") => visit(route, method).headers.get("x-middleware-next") === "1";

describe("closed site", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("leaves only the public pages open", () => {
    expect(allRoutes("page.tsx").filter((route) => passes(route)).sort()).toEqual([
      "/",
      "/blog",
      "/blog/logical-trading",
      "/contact",
      "/privacy",
      "/terms",
    ]);
  });

  it("closes every API except Paystack's own notifications", () => {
    const routes = allRoutes("route.ts");
    expect(routes.length).toBeGreaterThan(20);
    expect(routes.filter((route) => passes(route, "POST"))).toEqual(["/api/billing/webhook"]);
    expect(visit("/api/auth/login", "POST").status).toBe(503);
  });

  it("sends visitors of closed pages to the homepage", () => {
    const res = visit("/signup");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://fxinsites.com/");
  });

  it("opens only while developing, and stays closed once built", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(passes("/planner")).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(passes("/planner")).toBe(false);
    expect(passes("/guard/simulator")).toBe(false);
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
