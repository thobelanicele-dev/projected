"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { EASE_IN_OUT, EASE_OUT } from "@/app/lib/beui/ease";

export interface Step {
  n: string;
  title: string;
  body: string;
}

// Every picture plays once, the first time it scrolls into view, then stays still.
const ONCE = { once: true, amount: 0.5 } as const;

// --- Step 1: the three things a trader has to say, arriving one after another ---

const IDEA = [
  { line: "Buy gold above 2,410", dot: "bg-zinc-100" },
  { line: "Get out at 2,395", dot: "bg-red-400" },
  { line: "Aim for 2,450", dot: "bg-emerald-400" },
];

function DescribePicture({ reduce }: { reduce: boolean }) {
  return (
    <ul className="flex h-full flex-col justify-center gap-3 p-6">
      {IDEA.map((item, i) => (
        <motion.li
          key={item.line}
          initial={reduce ? false : { opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={ONCE}
          transition={{ duration: 0.5, delay: i * 0.25, ease: EASE_OUT }}
          className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3.5 text-base text-zinc-200"
        >
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${item.dot}`} />
          {item.line}
        </motion.li>
      ))}
    </ul>
  );
}

// --- Step 2: one idea goes through five checks, and one of them speaks up -------

const LANES = [40, 92, 144, 196, 248];
const FLAGGED_LANE = 1;

function CheckPicture({ reduce }: { reduce: boolean }) {
  return (
    <svg
      viewBox="0 0 400 288"
      role="img"
      aria-label="One idea runs through five safety checks. Four pass and one is flagged."
      className="h-full w-full"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {LANES.map((y, i) => {
        const wire = `M48 144 C110 144 110 ${y} 172 ${y} H228 C290 ${y} 290 144 352 144`;
        return (
          <g key={y}>
            <path d={wire} className="stroke-zinc-700" strokeWidth={1.5} />
            {/* A light that travels down the wire twice, then fades away. */}
            {!reduce && (
              <motion.path
                d={wire}
                className="stroke-emerald-400"
                strokeWidth={2.5}
                initial={{ pathLength: 0.12, pathOffset: 0, opacity: 0 }}
                whileInView={{ pathOffset: 0.88, opacity: [0, 1, 1, 0] }}
                viewport={ONCE}
                transition={{ duration: 1.8, delay: i * 0.1, ease: EASE_IN_OUT, repeat: 1 }}
              />
            )}
          </g>
        );
      })}
      {LANES.map((y, i) => (
        <g key={y} transform={`translate(200 ${y})`} strokeWidth={2} className={i === FLAGGED_LANE ? "stroke-orange-400" : "stroke-emerald-400"}>
          <circle r={17} className="fill-black" />
          {i === FLAGGED_LANE ? <path d="M0-7v8M0 7v.1" strokeWidth={2.6} /> : <path d="M-6 .5-1.5 5 6.5-5" />}
        </g>
      ))}
      <circle cx={48} cy={144} r={10} className="fill-zinc-100" />
      <circle cx={352} cy={144} r={10} className="fill-emerald-400" />
    </svg>
  );
}

// --- Step 3: the plan is the dashed line, what happened is the solid one ---------

const DRAW_SECONDS = 1.3;

function ComparePicture({ reduce }: { reduce: boolean }) {
  return (
    <svg
      viewBox="0 0 400 288"
      role="img"
      aria-label="The planned path of a trade as a dashed line, and what really happened as a solid line that ends lower."
      className="h-full w-full"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M36 226 348 62" className="stroke-zinc-600" strokeWidth={2} strokeDasharray="6 8" />
      <motion.path
        d="M36 226 82 190 118 212 166 150 204 172 250 120 292 142 348 122"
        className="stroke-emerald-400"
        strokeWidth={2.5}
        initial={reduce ? false : { pathLength: 0 }}
        whileInView={{ pathLength: 1 }}
        viewport={ONCE}
        transition={{ duration: DRAW_SECONDS, ease: EASE_IN_OUT }}
      />
      <circle cx={36} cy={226} r={6} className="fill-zinc-100" />
      <text x={352} y={42} textAnchor="end" className="fill-zinc-400 text-[15px]">
        Your plan
      </text>
      <motion.g
        initial={reduce ? false : { opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={ONCE}
        transition={{ duration: 0.4, delay: DRAW_SECONDS - 0.2 }}
      >
        <circle cx={348} cy={122} r={6} className="fill-emerald-400" />
        <text x={352} y={194} textAnchor="end" className="fill-zinc-100 text-[15px]">
          What happened
        </text>
      </motion.g>
    </svg>
  );
}

/** The three "How it works" steps, each with a picture of what happens in it. */
export function HowItWorksSteps({ steps }: { steps: Step[] }) {
  const reduce = useReducedMotion() ?? false;
  const pictures: ReactNode[] = [
    <DescribePicture key="describe" reduce={reduce} />,
    <CheckPicture key="check" reduce={reduce} />,
    <ComparePicture key="compare" reduce={reduce} />,
  ];

  return (
    <ol className="mt-10 grid grid-cols-1 gap-12 md:grid-cols-3 md:gap-6">
      {steps.map((step, i) => (
        <li key={step.n}>
          <div className="h-72 overflow-hidden rounded-xl border border-zinc-800 bg-black md:h-64 lg:h-80">{pictures[i]}</div>
          <p className="mt-6 font-mono text-xs text-emerald-500/70">{step.n}</p>
          <h3 className="mt-2 text-base font-medium text-zinc-100">{step.title}</h3>
          <p className="mt-2 text-sm leading-relaxed text-zinc-500">{step.body}</p>
        </li>
      ))}
    </ol>
  );
}
