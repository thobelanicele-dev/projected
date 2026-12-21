import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// The web app is closed to everyone, including people who are already signed
// in. Only the pages listed here can be reached; anything not listed is
// blocked, so a new or forgotten route stays shut by default.
//
// While developing on this computer (`npm run demo` or `npm run dev`) the app is
// open. A built site is always closed: NODE_ENV is "production" there.
//
// To reopen the app, delete this file. The homepage from before the closure
// (pricing, sign-up buttons) is on the branch saved/full-app-2026-12-22.
const OPEN_PATHS = new Set([
  "/",
  "/blog",
  "/contact",
  "/privacy",
  "/terms",
  "/robots.txt",
  "/sitemap.xml",
  "/favicon.ico",
  "/icon.svg",
  // Paystack reports cancellations and payments here. It gives visitors no
  // access (requests must carry Paystack's signature), and closing it would
  // leave subscription records out of date.
  "/api/billing/webhook",
]);

const OPEN_PREFIXES = ["/blog/", "/_next/", "/_vercel/"];

export function isOpenPath(pathname: string): boolean {
  return OPEN_PATHS.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "development") return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (isOpenPath(pathname)) return NextResponse.next();

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "FxInsites is currently closed." }, { status: 503 });
  }

  // 303 turns a form post into a plain page visit. It is temporary, so
  // browsers won't remember it once the app reopens.
  return NextResponse.redirect(new URL("/", request.url), 303);
}
