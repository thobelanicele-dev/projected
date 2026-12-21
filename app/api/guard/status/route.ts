import { NextResponse } from "next/server";
import { query } from "@/app/lib/db";
import { guardRoute } from "@/app/lib/guard/guardRoute";
import { getGuardStatus } from "@/app/lib/guard/service";

export async function GET() {
  return guardRoute("status", async (session) =>
    NextResponse.json(await getGuardStatus(query, session.id, Date.now()))
  );
}
