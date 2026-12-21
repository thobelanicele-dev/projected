import { NextResponse } from "next/server";
import { query } from "@/app/lib/db";
import { guardRoute } from "@/app/lib/guard/guardRoute";
import { listEvents } from "@/app/lib/guard/service";

const MAX_EVENTS = 50;

export async function GET() {
  return guardRoute("events", async (session) =>
    NextResponse.json({ events: await listEvents(query, session.id, MAX_EVENTS) })
  );
}
