import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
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
});
