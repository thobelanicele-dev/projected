"use client";

import { useEffect, useState } from "react";
import { useGuard } from "@/app/components/guard/GuardProvider";
import { ACTION_TITLES, describeSignal } from "@/app/lib/guard/messages";
import type { GuardEvent } from "@/app/lib/guard/service";

/** Every time the guard stepped in, newest first. */
export function GuardMoments({ emptyText, limit }: { emptyText?: string; limit?: number }) {
  const { status } = useGuard();
  const latestId = status?.latestEvent?.id ?? null;
  const [events, setEvents] = useState<GuardEvent[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/guard/events", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setEvents(data.events);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [latestId]);

  if (!events || events.length === 0) {
    return events && emptyText ? <p className="text-sm text-zinc-500">{emptyText}</p> : null;
  }

  return (
    <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-950">
      {events.slice(0, limit).map((event) => (
        <li key={event.id} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="flex items-center gap-2 text-sm font-medium text-zinc-200">
              <span
                aria-hidden
                className={`h-2 w-2 shrink-0 rounded-full ${event.severity === "high" ? "bg-red-400" : "bg-orange-400"}`}
              />
              {ACTION_TITLES[event.action]}
            </p>
            <time dateTime={new Date(event.createdAt).toISOString()} className="text-xs text-zinc-500">
              {new Date(event.createdAt).toLocaleString(undefined, {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </div>
          <ul className="mt-1 space-y-0.5 pl-4 text-sm text-zinc-400">
            {event.signals.map((signal) => (
              <li key={signal.kind}>{describeSignal(signal)}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** The journal page's section. Shows nothing at all until the guard has stepped in at least once. */
export function JournalGuardMoments() {
  const { status } = useGuard();
  if (!status?.latestEvent) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xs uppercase tracking-wide text-zinc-500">Guard moments</h2>
      <p className="mb-3 mt-1 text-xs text-zinc-500">
        Times your guard stepped in. How were you feeling?
      </p>
      <GuardMoments limit={10} />
    </section>
  );
}
