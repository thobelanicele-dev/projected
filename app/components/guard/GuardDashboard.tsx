"use client";

import Link from "next/link";
import { useState } from "react";
import { GuardMoments } from "@/app/components/guard/GuardMoments";
import { useGuard } from "@/app/components/guard/GuardProvider";
import { GuardRulesForm } from "@/app/components/guard/GuardRulesForm";
import { BROKER_NOTE, RULE_LABELS } from "@/app/lib/guard/messages";
import { DEFAULT_RULES } from "@/app/lib/guard/rules";
import type { GuardStatus } from "@/app/lib/guard/service";
import type { GuardRules } from "@/app/lib/guard/types";
import { showToast } from "@/app/lib/toast";

function PendingChange({ rules, pending }: { rules: GuardRules; pending: NonNullable<GuardStatus["pending"]> }) {
  const { setStatus } = useGuard();
  const [busy, setBusy] = useState(false);
  const fields = (Object.keys(rules) as (keyof GuardRules)[]).filter((f) => rules[f] !== pending.rules[f]);
  const starts = new Date(pending.effectiveAt).toLocaleString(undefined, {
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: rules.timezone,
  });

  async function undo() {
    setBusy(true);
    try {
      const res = await fetch("/api/guard/rules", { method: "DELETE" });
      if (!res.ok) throw new Error();
      setStatus(await res.json());
      showToast({ message: "Undone. Your rules stay as they were.", tone: "success" });
    } catch {
      showToast({ message: "That didn't work. Please try again.", tone: "error" });
      setBusy(false);
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-500/40 bg-orange-500/10 px-4 py-3">
      <p className="text-sm text-zinc-200">
        Your easier rules start {starts}: {[...new Set(fields.map((f) => RULE_LABELS[f].toLowerCase()))].join(", ")}.
      </p>
      <button
        type="button"
        onClick={undo}
        disabled={busy}
        className="rounded-full border border-zinc-600 px-4 py-1.5 text-xs text-zinc-200 transition-colors hover:border-zinc-400 disabled:opacity-40"
      >
        Undo
      </button>
    </div>
  );
}

export function GuardDashboard({ showSimulator }: { showSimulator: boolean }) {
  const { status } = useGuard();

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Behaviour Guard</h1>
      <p className="mt-2 text-zinc-400">It helps you stop when losses make you want to trade more.</p>

      {/* Always on the page, so the tour has something to point at while the rest loads. */}
      <div data-tour="guard-parts" className="mt-8 min-h-64">
        {!status ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : (
          <>
            {status.rules && status.pending && <PendingChange rules={status.rules} pending={status.pending} />}
            <GuardRulesForm
              // Starts afresh only when the saved rules change, never while someone is typing.
              key={JSON.stringify(status.pending?.rules ?? status.rules)}
              status={status}
              initial={
                status.pending?.rules ??
                status.rules ?? { ...DEFAULT_RULES, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
              }
            />
          </>
        )}
      </div>

      {status?.rules && !status.today && (
        <p className="mt-6 rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-300">
          You&apos;re all set. Soon you&apos;ll be able to connect your trading account, and the guard will start watching.
        </p>
      )}

      {status?.latestEvent && (
        <section className="mt-10">
          <h2 className="mb-3 text-lg font-medium text-zinc-100">When it stepped in</h2>
          <GuardMoments />
        </section>
      )}

      <p className="mt-8 text-sm text-zinc-500">{BROKER_NOTE}</p>
      {showSimulator && (
        <Link href="/guard/simulator" className="mt-3 inline-block text-sm text-sky-400 hover:text-sky-300">
          Try it with pretend trades
        </Link>
      )}
    </>
  );
}
