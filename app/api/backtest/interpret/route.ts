import { anthropic } from "@ai-sdk/anthropic";
import { generateObject } from "ai";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/app/lib/auth/session";
import { checkAiAccess, MAX_STRATEGY_TOKENS, recordAiFailure, spendFromDailyTotal } from "@/app/lib/aiLimits";
import { effectiveTier, limitReachedMessage, PLAN_LIMITS } from "@/app/lib/planLimits";
import { consumeUsage, refundUsage } from "@/app/lib/planUsage";

const RATE_LIMIT = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_DESCRIPTION_LENGTH = 2000;

const strategySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ma_crossover"),
    fastPeriod: z.number().int().min(2).max(100),
    slowPeriod: z.number().int().min(3).max(300),
    maKind: z.enum(["sma", "ema"]),
  }),
  z.object({
    type: z.literal("breakout"),
    lookbackDays: z.number().int().min(2).max(200),
  }),
  z.object({
    type: z.literal("rsi"),
    period: z.number().int().min(2).max(50),
    oversold: z.number().min(1).max(49),
    overbought: z.number().min(51).max(99),
  }),
  z.object({
    type: z.literal("bollinger"),
    period: z.number().int().min(2).max(100),
    stdDevMultiplier: z.number().min(0.5).max(5),
  }),
  z.object({
    type: z.literal("macd"),
    fastPeriod: z.number().int().min(2).max(100),
    slowPeriod: z.number().int().min(3).max(300),
    signalPeriod: z.number().int().min(2).max(100),
  }),
]);

const responseSchema = z.object({
  strategy: strategySchema,
  stopLossPct: z.number().min(0.1).max(50),
  takeProfitPct: z.number().min(0.1).max(100),
  explanation: z
    .string()
    .describe(
      "Plain-English restatement of how the free-text description was mapped onto this structured strategy, including any assumptions made for unspecified parameters, so the trader can confirm it matches their intent before running."
    ),
});

const SYSTEM_PROMPT = `You are mapping a trader's plain-English strategy description onto one of exactly five supported, precisely-defined backtest templates. You must pick the single closest-matching template and fill in its parameters; you cannot invent a new strategy type or run logic outside these five.

1. ma_crossover: enter long when a faster moving average crosses above a slower one, short when it crosses below. Params: fastPeriod, slowPeriod, maKind (sma or ema).
2. breakout: enter long when price closes above the highest high of the last N days, short when it closes below the lowest low. Params: lookbackDays.
3. rsi: enter long when RSI crosses down into an oversold zone, short when it crosses up into an overbought zone. Params: period, oversold, overbought.
4. bollinger: mean-reversion, enter long when price closes below the lower Bollinger Band (mean minus stdDevMultiple standard deviations), short when it closes above the upper band. Params: period, stdDevMultiplier.
5. macd: enter long when the MACD line (fast EMA minus slow EMA) crosses above its own signal-line EMA, short when it crosses below. Params: fastPeriod, slowPeriod, signalPeriod.

Also infer a stop-loss percentage and take-profit percentage from the description if mentioned (e.g. "risk 2%, target 6%" or "1:3 risk reward"). If not mentioned, use conservative defaults (stopLossPct: 2, takeProfitPct: 6). These are only used if the trader ends up choosing a fixed-percentage stop in the app; ignore them otherwise.

If the description doesn't map cleanly onto one of these five templates, pick whichever is the closest conceptual match and clearly say so in the explanation; do not silently guess without flagging the mismatch. Be explicit in the explanation about every parameter you had to assume rather than read directly from the description, so the trader can correct anything that's wrong before running the backtest.`;

export async function POST(req: NextRequest) {
  let session;
  try {
    session = await getSession();
  } catch (error) {
    console.error("Session lookup failed", error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again in a moment." },
      { status: 503 }
    );
  }
  if (!session) {
    return NextResponse.json({ error: "You must be logged in." }, { status: 401 });
  }

  let description: unknown;
  try {
    ({ description } = await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (typeof description !== "string" || !description.trim()) {
    return NextResponse.json({ error: "A strategy description is required." }, { status: 400 });
  }

  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return NextResponse.json(
      { error: `Strategy description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.` },
      { status: 400 }
    );
  }

  try {
    const refused = await checkAiAccess(req, session.id, {
      name: "interpret",
      limit: RATE_LIMIT,
      windowMs: RATE_LIMIT_WINDOW_MS,
    });
    if (refused) return refused;
  } catch (error) {
    console.error("AI access check failed", error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again in a moment." },
      { status: 503 }
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "Server is missing ANTHROPIC_API_KEY." },
      { status: 500 }
    );
  }

  const tier = effectiveTier(session);
  const limit = PLAN_LIMITS[tier].strategyReads;
  let used = false;
  try {
    used = (await consumeUsage(session.id, "strategyReads", limit)).allowed;
    if (!used) {
      const error = `${limitReachedMessage("strategyReads", tier, limit)} You can still pick a template instead.`;
      return NextResponse.json({ error, code: "limit_reached" }, { status: 403 });
    }
    const refused = await spendFromDailyTotal();
    if (refused) {
      await refundUsage(session.id, "strategyReads");
      return refused;
    }
  } catch (error) {
    console.error("Usage check failed", error);
    if (used) await refundUsage(session.id, "strategyReads");
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again in a moment." },
      { status: 503 }
    );
  }

  try {
    const { object } = await generateObject({
      model: anthropic("claude-sonnet-5"),
      maxOutputTokens: MAX_STRATEGY_TOKENS,
      schema: responseSchema,
      system: SYSTEM_PROMPT,
      prompt: description,
    });

    return NextResponse.json(object);
  } catch (error) {
    console.error("Strategy interpretation failed", error);
    await refundUsage(session.id, "strategyReads");
    await recordAiFailure(session.id);
    return NextResponse.json(
      { error: "Failed to interpret strategy. Please try again or use a template instead." },
      { status: 500 }
    );
  }
}
