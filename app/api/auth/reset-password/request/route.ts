import { NextRequest, NextResponse } from "next/server";
import { query } from "@/app/lib/db";
import { generateToken, hashToken } from "@/app/lib/auth/tokens";
import { isValidEmail } from "@/app/lib/auth/validation";
import { sendPasswordResetEmail } from "@/app/lib/email";
import { mayEnter } from "@/app/lib/privateAccess";
import { getClientIp } from "@/app/lib/rateLimit";
import { checkSharedRateLimit } from "@/app/lib/sharedRateLimit";

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const RATE_LIMIT = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  const rateLimit = await checkSharedRateLimit(`reset-request:${getClientIp(req)}`, RATE_LIMIT, RATE_LIMIT_WINDOW_MS);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { email } = (body ?? {}) as { email?: unknown };
  if (typeof email !== "string" || !email.trim()) {
    return NextResponse.json({ error: "Email is required." }, { status: 400 });
  }

  const emailError = isValidEmail(email);
  if (emailError) {
    return NextResponse.json({ error: emailError }, { status: 400 });
  }

  // From here on, always respond the same way whether or not the account
  // exists or is invited: this is the email-enumeration-prevention boundary.
  const normalizedEmail = email.trim().toLowerCase();

  try {
    const rows = await query<{ id: string }>("SELECT id FROM users WHERE email = $1", [
      normalizedEmail,
    ]);
    const user = rows[0];

    // Only opening the email proves it is theirs, so the address just has to be on the list.
    const invited = mayEnter({ email: normalizedEmail, emailVerified: true });

    // For the owner's private logs. Never the address, and never in the answer.
    if (!user || !invited) {
      console.warn(`[reset] No link sent. Account found: ${user ? "yes" : "no"}. On the private list: ${invited ? "yes" : "no"}.`);
    }

    if (user && invited) {
      const token = generateToken();
      await query(
        "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
        [hashToken(token), user.id, Date.now() + RESET_TOKEN_TTL_MS]
      );
      await sendPasswordResetEmail(normalizedEmail, token);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Password reset request failed", error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again in a moment." },
      { status: 503 }
    );
  }
}
