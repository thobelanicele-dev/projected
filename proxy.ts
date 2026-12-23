import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionByToken, SESSION_COOKIE } from "@/app/lib/auth/session";
import { mayEnter, siteIsClosed } from "@/app/lib/privateAccess";

// The web app is closed. Only the pages listed here can be reached; anything not
// listed is blocked, so a new or forgotten route stays shut by default.
//
// The one exception is people on the private list (app/lib/privateAccess.ts).
// They log in at /login and can then use the whole app. If their login can't be
// checked, the app stays shut.
//
// While developing on this computer (`npm run demo` or `npm run dev`) the app is
// open. A built site is always closed: NODE_ENV is "production" there.
//
// To reopen the app to everyone, delete this file and make siteIsClosed() return
// false. The homepage from before the closure (pricing, sign-up buttons) is on
// the branch saved/full-app-2026-12-22.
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
  // The private way in. Logging in and sending a reset link both check the list
  // themselves. A new password alone lets nobody in: they still have to log in.
  "/login",
  "/forgot-password",
  "/reset-password",
  "/api/auth/reset-password/request",
  "/api/auth/reset-password/confirm",
  "/api/auth/login",
  "/api/auth/google",
  "/api/auth/google/callback",
]);

const OPEN_PREFIXES = ["/blog/", "/_next/", "/_vercel/"];

export function isOpenPath(pathname: string): boolean {
  return OPEN_PATHS.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

async function isInvited(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  try {
    return mayEnter(await getSessionByToken(token));
  } catch (error) {
    console.error("Could not check private access", error);
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (!siteIsClosed()) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname === "/login" && (await isInvited(request))) {
    return NextResponse.redirect(new URL("/home", request.url), 303);
  }
  if (isOpenPath(pathname) || (await isInvited(request))) return NextResponse.next();

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "FxInsites is currently closed." }, { status: 503 });
  }

  // 303 turns a form post into a plain page visit. It is temporary, so
  // browsers won't remember it once the app reopens.
  return NextResponse.redirect(new URL("/", request.url), 303);
}
