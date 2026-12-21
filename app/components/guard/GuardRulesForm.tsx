"use client";

import { useState } from "react";
import { Countdown } from "@/app/components/guard/Countdown";
import { useGuard } from "@/app/components/guard/GuardProvider";
import { Field, inputClass } from "@/app/components/TradeIdeaForm";
import { GUARD_PARTS, RESPONSE_LABELS } from "@/app/lib/guard/messages";
import type { GuardStatus } from "@/app/lib/guard/service";
import type { GuardResponse, GuardRules } from "@/app/lib/guard/types";
import { showToast } from "@/app/lib/toast";

type TypedField = "usualLots" | "sizeMultiplier" | "minutesAfterLoss" | "burstMultiplier" | "waitMinutes";
const TYPED_FIELDS: TypedField[] = ["usualLots", "sizeMultiplier", "minutesAfterLoss", "burstMultiplier", "waitMinutes"];

const REST_OF_DAY = "day";
const round = (value: number) => Math.round(value * 100) / 100;

function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = round(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** The usual choices, plus whatever is already set if it isn't one of them. */
function withCurrent(options: number[], current: number): number[] {
  return [...new Set([...options, current])].sort((a, b) => a - b);
}

function timezones(current: string): string[] {
  return [...new Set([current, "UTC", ...Intl.supportedValuesOf("timeZone")])].sort();
}

function Choices<T extends string | number>({
  question,
  name,
  options,
  value,
  onChange,
}: {
  question: string;
  name: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm text-zinc-300">{question}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span className="block rounded-full border border-zinc-700 px-3.5 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-500 peer-checked:border-emerald-400 peer-checked:bg-emerald-500/10 peer-checked:text-emerald-300 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-400">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** One of the guard's three parts: what it does, how it's going right now, and its question. */
function Part({
  index,
  now,
  alert,
  children,
}: {
  index: number;
  now: React.ReactNode;
  alert: boolean;
  children: React.ReactNode;
}) {
  const part = GUARD_PARTS[index];
  return (
    <section aria-label={part.title} className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-950 p-5">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/10 text-sm font-medium text-emerald-300">
        {index + 1}
      </span>
      <h2 className="mt-3 text-lg font-medium text-zinc-50">{part.title}</h2>
      <p className="mt-1 text-sm leading-relaxed text-zinc-400">{part.body}</p>
      <div className="mt-5 flex flex-1 flex-col gap-5">{children}</div>
      {now && (
        <p className="mt-5 flex items-center gap-2 border-t border-zinc-800 pt-4 text-sm text-zinc-200">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${alert ? "bg-orange-400" : "bg-emerald-400"}`} />
          <span>{now}</span>
        </p>
      )}
    </section>
  );
}

/** The guard's three parts and their settings. `initial` is what they last asked for, including anything still waiting. */
export function GuardRulesForm({ initial, status }: { initial: GuardRules; status: GuardStatus }) {
  const { setStatus } = useGuard();
  const [rules, setRules] = useState(initial);
  // Kept as typed, so a half-finished number like "0." isn't rewritten mid-way.
  const [typed, setTyped] = useState(
    () => Object.fromEntries(TYPED_FIELDS.map((f) => [f, String(initial[f])])) as Record<TypedField, string>
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNew = status.rules === null;
  const { today, baseline, cooldown } = status;
  const wanted: GuardRules = {
    ...rules,
    ...(Object.fromEntries(TYPED_FIELDS.map((f) => [f, parseFloat(typed[f])])) as Record<TypedField, number>),
  };
  const changed = (Object.keys(initial) as (keyof GuardRules)[]).some((f) => wanted[f] !== initial[f]);

  const set = (changes: Partial<GuardRules>) => setRules((current) => ({ ...current, ...changes }));
  const typedInput = (field: TypedField, label: string) => (
    <input
      type="number"
      inputMode="decimal"
      min="0"
      step="any"
      aria-label={label}
      value={typed[field]}
      onChange={(e) => setTyped((current) => ({ ...current, [field]: e.target.value }))}
      className={inputClass}
    />
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/guard/rules", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(wanted),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong.");
        return;
      }
      const saved = data as GuardStatus;
      setStatus(saved);
      showToast(
        saved.pending
          ? { message: "Saved. The easier rules start tomorrow.", tone: "warning" }
          : { message: isNew ? "Your guard is on." : "Saved.", tone: "success" }
      );
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="grid gap-4 md:grid-cols-3">
        <Part
          index={0}
          alert={today?.atRisk ?? false}
          now={
            today &&
            (today.lossesInARow === 0
              ? "No losses in a row right now"
              : `${today.lossesInARow} ${today.lossesInARow === 1 ? "loss" : "losses in a row"} today`)
          }
        >
          <Choices
            question="How many losses in a row is too many?"
            name="maxLosses"
            options={withCurrent([2, 3, 4, 5], rules.maxLosses).map((n) => ({ value: n, label: String(n) }))}
            value={rules.maxLosses}
            onChange={(maxLosses) => set({ maxLosses })}
          />
          <Choices
            question="How much of your money can you lose in a day?"
            name="maxDailyLossPct"
            options={withCurrent([2, 3, 5], rules.maxDailyLossPct).map((n) => ({ value: n, label: `${n}%` }))}
            value={rules.maxDailyLossPct}
            onChange={(maxDailyLossPct) => set({ maxDailyLossPct })}
          />
        </Part>

        <Part
          index={1}
          alert={false}
          now={
            today &&
            (baseline?.trusted
              ? `You usually trade ${round(baseline.medianLots)} lots`
              : "Still learning how you usually trade")
          }
        >
          <label className="block">
            <span className="mb-2 block text-sm text-zinc-300">How big are your trades, usually?</span>
            <span className="flex items-center gap-2">
              {typedInput("usualLots", "Your usual trade size in lots")}
              <span className="text-sm text-zinc-400">lots</span>
            </span>
          </label>
          <p className="text-sm text-zinc-500">A guess is fine. We learn the real number as you trade.</p>
        </Part>

        <Part
          index={2}
          alert={cooldown !== null}
          now={
            today &&
            (cooldown ? (
              <>
                On a break: <Countdown endsAt={cooldown.endsAt} /> left
              </>
            ) : (
              "No break right now"
            ))
          }
        >
          <Choices
            question="How long should your break be?"
            name="break"
            options={[
              ...withCurrent([30, 60, 120], rules.timeoutMinutes).map((n) => ({ value: String(n), label: duration(n) })),
              { value: REST_OF_DAY, label: "Rest of the day" },
            ]}
            value={rules.highResponse === "lock" ? REST_OF_DAY : String(rules.timeoutMinutes)}
            onChange={(choice) =>
              set(
                choice === REST_OF_DAY
                  ? { highResponse: "lock" }
                  : { highResponse: "timeout", timeoutMinutes: Number(choice) }
              )
            }
          />
        </Part>
      </div>

      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {(isNew || changed) && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-zinc-50 px-5 py-2.5 text-sm font-medium text-black transition-colors hover:bg-zinc-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? "Saving…" : isNew ? "Turn on my guard" : "Save"}
          </button>
          {!isNew && <p className="text-sm text-zinc-500">Stricter rules start now. Easier ones start tomorrow.</p>}
        </div>
      )}

      <details className="mt-6 rounded-xl border border-zinc-800 px-5 py-4">
        <summary className="cursor-pointer text-sm text-zinc-300 hover:text-zinc-100">
          More settings <span className="text-zinc-500">(you can leave these alone)</span>
        </summary>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <Field label="A trade is too big when it's" hint="times your usual size">
            {typedInput("sizeMultiplier", "How many times your usual size is too big")}
          </Field>
          <Field label="Wait after a loss" hint="minutes before the next trade">
            {typedInput("minutesAfterLoss", "Minutes to wait after a loss")}
          </Field>
          <Field label="Too many trades in an hour is" hint="times what you usually make">
            {typedInput("burstMultiplier", "How many times your usual number of trades is too many")}
          </Field>
          <Field label="If we notice only one sign">
            <select
              aria-label="If we notice only one sign"
              value={rules.lowResponse}
              onChange={(e) => set({ lowResponse: e.target.value as GuardResponse })}
              className={inputClass}
            >
              {(Object.entries(RESPONSE_LABELS) as [GuardResponse, string][]).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="A short break is" hint="minutes">
            {typedInput("waitMinutes", "Minutes in a short break")}
          </Field>
          <Field label="Your day starts at" hint="We start counting again from here.">
            <input
              type="time"
              aria-label="Your day starts at"
              required
              value={rules.resetTime}
              onChange={(e) => set({ resetTime: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Your timezone">
            <select
              aria-label="Your timezone"
              value={rules.timezone}
              onChange={(e) => set({ timezone: e.target.value })}
              className={inputClass}
            >
              {timezones(rules.timezone).map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-3 self-end pb-3 text-sm text-zinc-200">
            <input
              type="checkbox"
              checked={rules.enabled}
              onChange={(e) => set({ enabled: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Keep my guard on
          </label>
        </div>
      </details>
    </form>
  );
}
