"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Countdown } from "@/app/components/guard/Countdown";
import { useGuard } from "@/app/components/guard/GuardProvider";
import { ACTION_TITLES, BROKER_NOTE, describeSignal } from "@/app/lib/guard/messages";

// The pages people use to line up a trade. Everything else stays open during a
// break, so there's still a journal to look back on.
const PAUSED_PAGES = ["/planner", "/risk-calculator"];

function CooldownScreen() {
  const { status } = useGuard();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => headingRef.current?.focus(), []);

  if (!status?.cooldown) return null;
  const { cooldown } = status;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cooldown-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-black"
    >
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
        <p className="text-xs uppercase tracking-wide text-zinc-500">Behaviour Guard</p>
        <h1
          id="cooldown-title"
          ref={headingRef}
          tabIndex={-1}
          className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50 outline-none"
        >
          {ACTION_TITLES[cooldown.level]}
        </h1>
        <p className="mt-8 text-6xl font-semibold tracking-tight text-zinc-50 sm:text-7xl">
          <Countdown endsAt={cooldown.endsAt} />
        </p>
        <p className="mt-3 text-sm text-zinc-500">until you can make a new trade plan</p>

        <div className="mt-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 p-5 text-left">
          <p className="text-sm font-medium text-zinc-200">Why</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-zinc-400">
            {cooldown.signals.map((signal) => (
              <li key={signal.kind}>{describeSignal(signal)}</li>
            ))}
          </ul>
        </div>

        <p className="mt-6 text-sm leading-relaxed text-zinc-400">
          {BROKER_NOTE}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/journal"
            className="rounded-full bg-zinc-50 px-5 py-2.5 text-sm font-medium text-black transition-colors hover:bg-zinc-300"
          >
            Look back at your journal
          </Link>
          <Link
            href="/guard"
            className="rounded-full border border-zinc-700 px-5 py-2.5 text-sm text-zinc-200 transition-colors hover:border-zinc-500"
          >
            See your guard
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Covers the planning pages during a break, and shows a slim reminder on the others. */
export function GuardGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { status } = useGuard();
  const cooldown = status?.cooldown ?? null;
  const covered = cooldown !== null && PAUSED_PAGES.includes(pathname);

  return (
    <>
      {covered && <CooldownScreen />}
      {cooldown && !covered && (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-orange-500/40 bg-orange-500/10 px-4 py-3 text-sm text-zinc-200"
        >
          <span>You&apos;re on a break. New trade plans are paused.</span>
          <span className="font-medium">
            <Countdown endsAt={cooldown.endsAt} />
          </span>
        </div>
      )}
      {/* Kept in place underneath, so nothing typed into the page is lost. */}
      <div inert={covered}>{children}</div>
    </>
  );
}
