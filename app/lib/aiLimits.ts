import { NextRequest, NextResponse } from "next/server";
import { query } from "@/app/lib/db";
import { usageDay } from "@/app/lib/planLimits";
import { getClientIp } from "@/app/lib/rateLimit";
import { checkSharedRateLimit, hitSharedRateLimit } from "@/app/lib/sharedRateLimit";
import { CONSUME_SQL, PRUNE_OLDER_SQL, READ_USAGE_SQL } from "@/app/lib/usageSchema";

// Every AI request costs real money, so both AI routes go through these checks
// on top of each person's plan allowance. If a check that protects spending
// can't be done (the database is down), it throws and the route must refuse.

const DAY_MS = 24 * 60 * 60 * 1000;
const FAILURE_METRIC = "aiFailures";

/** Failed AI requests a person can have in a day. They get their allowance back, but we may still pay. */
export const MAX_AI_FAILURES_PER_DAY = 10;

/** AI requests allowed across everyone in a day, unless AI_DAILY_TOTAL says otherwise. */
export const DEFAULT_AI_DAILY_TOTAL = 100;

// The longest answer the AI may write, including its own thinking. Without
// this the AI package allows 128,000. A plan is usually about 2,000.
export const MAX_PLAN_TOKENS = 16_000;
export const MAX_STRATEGY_TOKENS = 8_000;

/** The site-wide daily total. A missing or mistyped setting falls back to the default, never to "no limit". */
export function aiDailyTotal(value: string | undefined = process.env.AI_DAILY_TOTAL): number {
  const text = value?.trim() ?? "";
  return /^\d+$/.test(text) ? Number(text) : DEFAULT_AI_DAILY_TOTAL;
}

function refuse(error: string, status: number, code: string, retryAfterSeconds?: number): NextResponse {
  return NextResponse.json(
    { error, code },
    { status, headers: retryAfterSeconds ? { "Retry-After": String(retryAfterSeconds) } : undefined }
  );
}

/**
 * The checks to make before using up any of a person's allowance: the off
 * switches, too many requests from one address, and too many failures today.
 * Returns the response to send when refused, or null to carry on.
 */
export async function checkAiAccess(
  req: NextRequest,
  userId: string,
  route: { name: string; limit: number; windowMs: number }
): Promise<NextResponse | null> {
  if (process.env.AI_OFF?.trim().toLowerCase() === "true") {
    return refuse("AI features are paused right now. Please try again later.", 503, "ai_paused");
  }

  const ip = await checkSharedRateLimit(`${route.name}:${getClientIp(req)}`, route.limit, route.windowMs);
  if (!ip.allowed) {
    return refuse(
      "Too many requests. Please wait a bit before trying again.",
      429,
      "too_many_requests",
      ip.retryAfterSeconds
    );
  }

  const [user] = await query<{ ai_off: boolean }>("SELECT ai_off FROM users WHERE id = $1", [userId]);
  if (!user || user.ai_off) {
    return refuse("AI features are turned off for your account. Please contact support.", 403, "ai_off");
  }

  const today = await query<{ metric: string; count: number }>(READ_USAGE_SQL, [userId, usageDay()]);
  const failures = today.find((row) => row.metric === FAILURE_METRIC)?.count ?? 0;
  if (failures >= MAX_AI_FAILURES_PER_DAY) {
    return refuse("Too many AI requests have failed today. Please try again tomorrow.", 429, "too_many_failures");
  }
  return null;
}

/**
 * Counts one request against the site-wide daily total. Call it last, right
 * before the AI, so people who were refused anyway don't use it up. It is never
 * given back, because a failed request may still have cost money.
 */
export async function spendFromDailyTotal(): Promise<NextResponse | null> {
  const total = aiDailyTotal();
  const { allowed } = await hitSharedRateLimit(`ai-total:${usageDay()}`, total, DAY_MS);
  if (allowed) return null;
  console.error(`AI daily total of ${total} reached; refusing AI requests until midnight UTC`);
  return refuse("AI features have reached today's limit. Please try again tomorrow.", 503, "ai_daily_total");
}

/** Notes that an AI request failed, so repeated failures can be stopped. Best effort. */
export async function recordAiFailure(userId: string): Promise<void> {
  try {
    const day = usageDay();
    const [row] = await query<{ count: number }>(CONSUME_SQL, [userId, FAILURE_METRIC, day, MAX_AI_FAILURES_PER_DAY]);
    if (row?.count === 1) await query(PRUNE_OLDER_SQL, [userId, FAILURE_METRIC, day]);
  } catch (error) {
    console.error("Failed to record an AI failure", error);
  }
}
