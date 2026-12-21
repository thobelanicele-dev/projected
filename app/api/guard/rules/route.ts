import { NextRequest, NextResponse } from "next/server";
import { query, withTransaction } from "@/app/lib/db";
import { guardRoute } from "@/app/lib/guard/guardRoute";
import { parseRules } from "@/app/lib/guard/rules";
import { cancelPendingRules, getGuardStatus, saveRules } from "@/app/lib/guard/service";

/** Saves the full set of rules. Stricter parts start now, looser ones at the next reset. */
export async function PUT(req: NextRequest) {
  return guardRoute("rules", async (session) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    const parsed = parseRules(body);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const now = Date.now();
    await withTransaction((run) => saveRules(run, session.id, parsed.rules, now));
    return NextResponse.json(await getGuardStatus(query, session.id, now));
  });
}

/** Drops a looser change that hasn't started yet. The rules themselves can't be deleted. */
export async function DELETE() {
  return guardRoute("rules", async (session) => {
    const now = Date.now();
    await withTransaction((run) => cancelPendingRules(run, session.id, now));
    return NextResponse.json(await getGuardStatus(query, session.id, now));
  });
}
