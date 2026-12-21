import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { query, withTransaction } from "@/app/lib/db";
import { notifyGuardEvent } from "@/app/lib/guard/notify";
import { guardRoute } from "@/app/lib/guard/guardRoute";
import {
  deleteAccount,
  getOrCreateAccount,
  importHistory,
  listTodaysTrades,
  loadRules,
  processTrade,
} from "@/app/lib/guard/service";
import { normalHistory, SIMULATOR_BALANCE, simulatorAllowed } from "@/app/lib/guard/simulator";
import { tradingDay } from "@/app/lib/guard/tradingDay";
import type { GuardTrade } from "@/app/lib/guard/types";

const notFound = () => NextResponse.json({ error: "Not found." }, { status: 404 });
const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export async function GET() {
  if (!simulatorAllowed()) return notFound();
  return guardRoute("simulate", async (session) =>
    NextResponse.json({ trades: await listTodaysTrades(query, session.id, Date.now()) })
  );
}

/** Feeds pretend trades to the guard, through exactly the same code real ones will use. */
export async function POST(req: NextRequest) {
  if (!simulatorAllowed()) return notFound();
  return guardRoute("simulate", async (session) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const now = Date.now();

    if (body.action === "reset") {
      await deleteAccount(query, session.id, "simulator");
      if (body.rules === true) await query("DELETE FROM guard_rules WHERE user_id = $1", [session.id]);
      return NextResponse.json({ ok: true });
    }

    const { current } = await loadRules(query, session.id, now);
    if (!current) {
      return NextResponse.json({ error: "Set your guard rules first." }, { status: 409 });
    }
    const { rules } = current;
    const account = await getOrCreateAccount(query, session.id, "simulator", SIMULATOR_BALANCE, now);

    if (body.action === "history") {
      const { start } = tradingDay(now, rules.resetTime, rules.timezone);
      await withTransaction((run) => importHistory(run, account.id, normalHistory(start, rules.usualLots)));
      return NextResponse.json({ ok: true });
    }

    let trade: GuardTrade;
    if (body.action === "open") {
      const { lots, symbol } = body;
      if (!isAmount(lots) || lots <= 0 || lots > 10_000 || typeof symbol !== "string" || !symbol || symbol.length > 20) {
        return NextResponse.json({ error: "Enter an instrument and a trade size above 0." }, { status: 400 });
      }
      trade = {
        id: `sim-${randomUUID()}`,
        symbol,
        side: "buy",
        lots,
        openedAt: now,
        closedAt: null,
        profit: null,
        riskAmount: null,
      };
    } else if (body.action === "close") {
      const { profit } = body;
      if (!isAmount(profit)) return NextResponse.json({ error: "Enter how the trade ended." }, { status: 400 });
      const open = (await listTodaysTrades(query, session.id, now)).find((t) => t.closedAt === null);
      if (!open) return NextResponse.json({ error: "There's no open trade to close." }, { status: 409 });
      trade = { ...open, closedAt: now, profit };
    } else {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }

    const result = await withTransaction((run) =>
      processTrade(run, {
        userId: session.id,
        accountId: account.id,
        trade,
        moment: trade.closedAt === null ? "open" : "close",
        now,
      })
    );
    if (result) await notifyGuardEvent(session.email, result, rules.timezone);
    return NextResponse.json({ event: result?.event ?? null });
  });
}
