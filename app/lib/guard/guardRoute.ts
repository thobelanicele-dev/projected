import { NextResponse } from "next/server";
import { getSession, type SessionUser } from "@/app/lib/auth/session";
import { checkRateLimit } from "@/app/lib/rateLimit";

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
// Every open page asks for the guard's state every five seconds (120 times in
// this window), so this leaves room for several tabs.
const RATE_LIMIT = 1200;

/** The checks every guard route shares: logged in, not flooding us, and a friendly message if it breaks. */
export async function guardRoute(
  name: string,
  work: (session: SessionUser) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "You must be logged in." }, { status: 401 });

    const rateLimit = checkRateLimit(`guard:${session.id}`, RATE_LIMIT, RATE_LIMIT_WINDOW_MS);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a bit." },
        { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
      );
    }
    return await work(session);
  } catch (error) {
    console.error(`Guard ${name} failed`, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again in a moment." },
      { status: 503 }
    );
  }
}
