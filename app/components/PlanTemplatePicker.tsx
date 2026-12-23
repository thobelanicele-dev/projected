import { PLAN_TEMPLATES, type PlanTemplate } from "@/app/lib/planTemplates";

// Drawn for buying; selling is the same picture upside down.
const SHAPES = {
  break: { level: 18, line: "M4 40 L22 20 L38 35 L56 20 L70 31 L86 10 L98 14 L116 4", entry: [98, 14] },
  bounce: { level: 38, line: "M4 10 L24 37 L42 16 L66 37 L80 26 L92 29 L116 8", entry: [80, 26] },
} as const;

function TemplateChart({ template }: { template: PlanTemplate }) {
  const { level, line, entry } = SHAPES[template.shape];
  const buy = template.direction === "long";
  return (
    <svg viewBox="0 0 120 48" aria-hidden="true" className={`h-14 w-full ${buy ? "text-emerald-400" : "text-red-400"}`}>
      <g transform={buy ? undefined : "matrix(1 0 0 -1 0 48)"}>
        <line x1="0" x2="120" y1={level} y2={level} strokeDasharray="3 3" className="stroke-zinc-600" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={entry[0]} cy={entry[1]} r="3.5" fill="currentColor" />
      </g>
    </svg>
  );
}

export function PlanTemplatePicker({ onPick }: { onPick: (template: PlanTemplate) => void }) {
  return (
    <div>
      <p className="text-base font-medium text-zinc-200">Pick a pattern</p>
      <p className="mt-1 text-sm text-zinc-500">
        These show what to look for. They aren&apos;t trade tips: you choose the market and the prices. The dot is
        where you&apos;d get in.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PLAN_TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onPick(t)}
            className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-left transition-colors hover:border-zinc-600"
          >
            <TemplateChart template={t} />
            <span className="mt-3 flex items-center justify-between gap-2">
              <span className="text-base font-medium text-zinc-100">{t.title}</span>
              <span className={`text-sm font-medium ${t.direction === "long" ? "text-emerald-400" : "text-red-400"}`}>
                {t.direction === "long" ? "Buy" : "Sell"}
              </span>
            </span>
            <span className="mt-1 text-sm text-zinc-400">{t.description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
