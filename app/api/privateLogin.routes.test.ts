import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { hashPassword } from "@/app/lib/auth/password";

const PASSWORD = "correct horse battery staple 42";
const state = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  claims: {} as Record<string, unknown>,
  queries: 0,
  sessions: 0,
  resetEmails: [] as string[],
}));

vi.mock("@/app/lib/email", () => ({
  sendPasswordResetEmail: async (to: string) => void state.resetEmails.push(to),
}));

vi.mock("@/app/lib/db", () => ({
  query: async () => {
    state.queries += 1;
    return state.user ? [state.user] : [];
  },
}));
vi.mock("@/app/lib/auth/session", () => ({ createSession: async () => void (state.sessions += 1) }));
vi.mock("@/app/lib/sharedRateLimit", () => ({ checkSharedRateLimit: async () => ({ allowed: true }) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => ({ value: JSON.stringify({ state: "s", codeVerifier: "v", nonce: "n" }) }),
    delete: () => {},
  }),
}));
vi.mock("@/app/lib/auth/google", () => ({
  GOOGLE_OAUTH_COOKIE: "google",
  getGoogleAuthServer: async () => ({}),
  getGoogleClient: () => ({}),
  getGoogleClientAuth: () => ({}),
  getGoogleRedirectUri: () => "",
  oauth: {
    AuthorizationResponseError: class extends Error {},
    validateAuthResponse: () => new URLSearchParams(),
    authorizationCodeGrantRequest: async () => ({}),
    processAuthorizationCodeResponse: async () => ({}),
    getValidatedIdTokenClaims: () => state.claims,
  },
}));

import { GET as googleCallback } from "@/app/api/auth/google/callback/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as requestReset } from "@/app/api/auth/reset-password/request/route";

const signIn = (email: string, password = PASSWORD) =>
  login(new NextRequest("https://fxinsites.com/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }));
const withGoogle = async (email: string) => {
  state.claims = { sub: "g1", email, email_verified: true };
  const res = await googleCallback(new NextRequest("https://fxinsites.com/api/auth/google/callback"));
  return new URL(res.headers.get("location")!);
};

describe("logging in while the site is closed", () => {
  beforeEach(() => {
    vi.stubEnv("PREMIUM_ACCESS_EMAILS", "owner@example.com");
    state.user = { id: "u1", user_id: "u1", password_hash: hashPassword(PASSWORD), email_verified: true };
    state.queries = 0;
    state.sessions = 0;
    state.resetEmails = [];
  });

  it("lets someone on the list in", async () => {
    expect((await signIn("Owner@example.com")).status).toBe(200);
    expect((await withGoogle("owner@example.com")).pathname).toBe("/home");
    expect(state.sessions).toBe(2);
  });

  it("refuses everyone else, without starting a session", async () => {
    const res = await signIn("stranger@example.com");
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("not_invited");
    expect(state.sessions).toBe(0);
  });

  it("doesn't mention the list to someone with the wrong password", async () => {
    expect((await signIn("stranger@example.com", "wrong")).status).toBe(401);
  });

  it("refuses a stranger's Google login before touching the database", async () => {
    expect((await withGoogle("stranger@example.com")).searchParams.get("error")).toBe("google-not-invited");
    expect(state.queries).toBe(0);
    expect(state.sessions).toBe(0);
  });

  it("sends reset links only to people on the list, with the same answer for everyone", async () => {
    const answers = [];
    for (const email of ["Owner@example.com", "stranger@example.com"]) {
      const res = await requestReset(
        new NextRequest("https://fxinsites.com/api/auth/reset-password/request", { method: "POST", body: JSON.stringify({ email }) })
      );
      answers.push([res.status, await res.json()]);
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(state.resetEmails).toEqual(["owner@example.com"]);
  });
});
