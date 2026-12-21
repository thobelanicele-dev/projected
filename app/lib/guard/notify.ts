import { sendGuardAlertEmail } from "@/app/lib/email";
import { ACTION_TITLES, describeSignals } from "@/app/lib/guard/messages";
import type { ProcessedTrade } from "@/app/lib/guard/service";

/**
 * Emails the trader, but only when things have become more serious than
 * anything else today, so a bad day brings a few emails and not dozens. A
 * failed email is logged and never undoes what the guard already recorded.
 */
export async function notifyGuardEvent(to: string, result: ProcessedTrade, timezone: string): Promise<void> {
  if (!result.moreSerious) return;
  const until =
    result.cooldownEndsAt === null
      ? null
      : new Date(result.cooldownEndsAt).toLocaleString("en-GB", {
          weekday: "long",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: timezone,
        });
  try {
    await sendGuardAlertEmail(to, ACTION_TITLES[result.event.action], describeSignals(result.event.signals), until);
  } catch (error) {
    console.error("Guard alert email failed", error);
  }
}
