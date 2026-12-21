"use client";

import { useEffect, useState } from "react";
import { GUARD_CHANGED_EVENT, useGuard } from "@/app/components/guard/GuardProvider";

const two = (n: number) => String(n).padStart(2, "0");

/** Time left, as "09:58" or "3:09:58". */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
}

/** Counts down on the server's clock, and asks for a fresh status when it reaches zero. */
export function Countdown({ endsAt }: { endsAt: number }) {
  const { clockOffset } = useGuard();
  const [now, setNow] = useState(() => Date.now());
  const remaining = endsAt - (now + clockOffset);
  const finished = remaining <= 0;

  useEffect(() => {
    if (finished) {
      window.dispatchEvent(new Event(GUARD_CHANGED_EVENT));
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [finished]);

  return (
    <span role="timer" className="tabular-nums">
      {formatRemaining(remaining)}
    </span>
  );
}
