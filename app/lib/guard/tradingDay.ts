import type { GuardDay } from "@/app/lib/guard/types";

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function localParts(at: number, timezone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** How far ahead of UTC the timezone is at this moment, in ms. */
function offsetAt(at: number, timezone: string): number {
  const p = localParts(at, timezone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}

/**
 * The real moment a wall clock shows this date and time. When the clocks go
 * forward and that time never happens, this gives the moment just after the gap.
 */
function zonedTime(year: number, month: number, day: number, minutes: number, timezone: string): number {
  const wall = Date.UTC(year, month - 1, day, 0, minutes);
  const first = wall - offsetAt(wall, timezone);
  const second = wall - offsetAt(first, timezone);
  if (first === second) return first;
  return second + offsetAt(second, timezone) === wall ? second : Math.max(first, second);
}

/** The trading day that `now` falls in. It starts and ends at the trader's reset time. */
export function tradingDay(now: number, resetTime: string, timezone: string): GuardDay {
  const [hours, mins] = resetTime.split(":").map(Number);
  const minutes = hours * 60 + mins;
  const today = localParts(now, timezone);
  const resetOn = (dayShift: number) => {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + dayShift));
    return zonedTime(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), minutes, timezone);
  };

  const todayReset = resetOn(0);
  return now >= todayReset ? { start: todayReset, end: resetOn(1) } : { start: resetOn(-1), end: todayReset };
}
