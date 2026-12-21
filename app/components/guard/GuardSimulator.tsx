"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { GuardMoments } from "@/app/components/guard/GuardMoments";
import { GUARD_CHANGED_EVENT, useGuard } from "@/app/components/guard/GuardProvider";
import { Field, inputClass } from "@/app/components/TradeIdeaForm";
import { REVENGE_DAY } from "@/app/lib/guard/simulator";
import type { GuardTrade } from "@/app/lib/guard/types";
import { showToast } from "@/app/lib/toast";

const primary =
  "rounded-full bg-zinc-50 px-5 py-2.5 text-sm font-medium text-black transition-colors hover:bg-zinc-300 disabled:cursor-not-allowed disabled:opacity-40";
const secondary =
  "rounded-full border border-zinc-700 px-4 py-2 text-sm text-zinc-200 transition-colors hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40";

const money = (n: number) => `${n < 0 ? "-" : "+"}$${Math.abs(n).toLocaleString("en-US")}`;

export function GuardSimulator() {
  const { status } = useGuard();
  const [trades, setTrades] = useState<GuardTrade[]>([]);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [symbol, setSymbol] = useState("EUR/USD");
  const [lots, setLots] = useState("0.5");
  const [result, setResult] = useState("-50");

  const loadTrades = useCallback(
    () =>
      fetch("/api/guard/simulate", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => data && setTrades(data.trades))
        .catch(() => {}),
    []
  );
  useEffect(() => {
    void loadTrades();
  }, [loadTrades]);

  /** Sends one or more actions in order, stopping at the first problem. */
  async function send(...actions: Record<string, unknown>[]): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      for (const action of actions) {
        const res = await fetch("/api/guard/simulate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
        });
        if (!res.ok) {
          setError((await res.json()).error ?? "Something went wrong.");
          return false;
        }
      }
      return true;
    } catch {
      setError("Could not reach the server. Please try again.");
      return false;
    } finally {
      await loadTrades();
      window.dispatchEvent(new Event(GUARD_CHANGED_EVENT));
      setBusy(false);
    }
  }

  if (!status) return <p className="text-sm text-zinc-500">Loading…</p>;

  if (!status.rules) {
    return (
      <>
        <h1 className="text-3xl font-semibold tracking-tight">Guard simulator</h1>
        <p className="mt-4 text-zinc-400">
          The guard needs your rules before it can react.{" "}
          <Link href="/guard" className="text-sky-400 hover:text-sky-300">
            Set your rules first
          </Link>
        </p>
      </>
    );
  }

  const usualLots = status.baseline?.medianLots ?? status.rules.usualLots;
  const next = REVENGE_DAY[step];

  async function playStep() {
    const action = next.open ? { action: "open", symbol: "EUR/USD", lots: next.open * usualLots } : { action: "close", profit: next.close };
    if (await send(action)) setStep((s) => s + 1);
  }

  async function startOver(rules: boolean) {
    if (await send({ action: "reset", rules })) {
      setStep(0);
      showToast({ message: rules ? "Cleared the pretend trades and your rules." : "Cleared the pretend trades.", tone: "success" });
    }
  }

  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Guard simulator</h1>
      <p className="mt-2 text-zinc-400">
        Feed the guard pretend trades and watch how it reacts. It starts with $10,000 of pretend money. This page only
        exists on your own computer.
      </p>

      {error && (
        <div role="alert" className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-sm font-medium text-zinc-200">1. Teach it what&apos;s normal</h2>
            <p className="mt-1 text-sm text-zinc-400">
              {status.baseline?.trusted
                ? `It has learned from ${status.baseline.sampleSize} past trades: about ${usualLots} lots each.`
                : `Adds 30 calm trades from the past ten days, ${status.rules.usualLots} lots each.`}
            </p>
            <button
              type="button"
              disabled={busy || status.baseline?.trusted}
              onClick={() => send({ action: "history" })}
              className={`${secondary} mt-4`}
            >
              Load 30 normal trades
            </button>
          </section>

          <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-sm font-medium text-zinc-200">2. Play a revenge-trading day</h2>
            <ol className="mt-3 space-y-1.5 text-sm">
              {REVENGE_DAY.map((s, i) => (
                <li
                  key={s.label}
                  aria-current={i === step ? "step" : undefined}
                  className={i < step ? "text-zinc-600" : i === step ? "font-medium text-zinc-50" : "text-zinc-400"}
                >
                  {i + 1}. {s.label}
                </li>
              ))}
            </ol>
            <button type="button" disabled={busy || !next} onClick={playStep} className={`${primary} mt-4`}>
              {next ? "Play next step" : "Finished"}
            </button>
          </section>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(
                { action: "open", symbol: symbol.trim(), lots: parseFloat(lots) },
                { action: "close", profit: parseFloat(result) }
              );
            }}
            className="rounded-lg border border-zinc-800 bg-zinc-950 p-5"
          >
            <h2 className="mb-3 text-sm font-medium text-zinc-200">Or add your own trade</h2>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Trading">
                <input value={symbol} onChange={(e) => setSymbol(e.target.value)} required maxLength={20} className={inputClass} />
              </Field>
              <Field label="Lots">
                <input type="number" step="any" min="0" value={lots} onChange={(e) => setLots(e.target.value)} required className={inputClass} />
              </Field>
              <Field label="Result ($)">
                <input type="number" step="any" value={result} onChange={(e) => setResult(e.target.value)} required className={inputClass} />
              </Field>
            </div>
            <button type="submit" disabled={busy} className={`${secondary} mt-4`}>
              Add trade
            </button>
          </form>

          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => startOver(false)} className={secondary}>
              Start over
            </button>
            <button type="button" disabled={busy} onClick={() => startOver(true)} className={secondary}>
              Start over and forget my rules
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <section>
            <h2 className="mb-3 text-sm font-medium text-zinc-200">How the guard reacted</h2>
            <GuardMoments emptyText="All calm so far." />
            {status.cooldown && (
              <Link href="/planner" className="mt-3 inline-block text-sm text-sky-400 hover:text-sky-300">
                Open the planner to see the break screen
              </Link>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-sm font-medium text-zinc-200">Today&apos;s pretend trades</h2>
            {trades.length === 0 ? (
              <p className="text-sm text-zinc-500">No trades yet today.</p>
            ) : (
              <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-950 text-sm">
                {trades.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-zinc-300">
                      {t.symbol} · {t.lots} {t.lots === 1 ? "lot" : "lots"}
                    </span>
                    {t.profit === null ? (
                      <span className="text-zinc-500">Open</span>
                    ) : (
                      <span className={t.profit < 0 ? "text-red-400" : "text-emerald-400"}>{money(t.profit)}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
