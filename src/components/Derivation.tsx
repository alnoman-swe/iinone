import type { Derivation as D, Step } from "@/lib/manday/types";

/**
 * The signature of the product. A spreadsheet gives you a number; this gives you
 * the trace that produced it — every step drawn to scale, stamped with the
 * clause it came from, in the pen colour of what it did to the value.
 */

const penFor = (s: Step) => {
  if (s.op === "override") return "var(--color-pen-amber)";
  if (s.op === "cap") return "var(--color-pen-amber)";
  if (s.op === "base") return "var(--color-ink)";
  return s.to > s.from ? "var(--color-pen-red)" : "var(--color-pen-blue)";
};

const delta = (s: Step) => {
  if (s.op === "base") return null;
  if (s.op === "percent") return `${s.amount! > 0 ? "+" : ""}${s.amount}%`;
  if (s.op === "add") return `+${s.amount} d`;
  if (s.op === "cap") return "capped";
  if (s.op === "override") return "replaced";
  return null;
};

export function Derivation({ derivation, dense = false }: { derivation: D; dense?: boolean }) {
  const scale = Math.max(...derivation.steps.flatMap((s) => [s.from, s.to]), derivation.initial, 1);

  return (
    <div>
      <ol className="divide-y divide-outline-variant/60">
        {derivation.steps.map((step, i) => {
          const pen = penFor(step);
          const d = delta(step);
          return (
            <li key={i} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 px-7 py-4">
              <div className="min-w-0">
                <div className="stamp">{step.rule}</div>
                <div className="mt-0.5 text-sm leading-snug">{step.label}</div>
                {step.justification && (
                  <div className="mt-1 border-l-2 pl-2 text-xs text-muted" style={{ borderColor: pen }}>
                    {step.justification}
                  </div>
                )}
              </div>

              <div className="text-right">
                {d && (
                  <div className="num text-xs" style={{ color: pen }}>
                    {d}
                  </div>
                )}
                <div className="num text-base font-medium">{step.to.toFixed(2)}</div>
              </div>

              {/* The trace: the running value drawn to scale. */}
              <div className="col-span-2 h-[3px] bg-ground" role="presentation">
                <div
                  className="trace h-full"
                  style={{
                    width: `${Math.min(100, (step.to / scale) * 100)}%`,
                    background: pen,
                    animationDelay: `${i * 45}ms`,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex items-baseline justify-between border-t border-outline-variant px-7 py-4">
        <span className="eyebrow">Initial certification audit</span>
        <span className="num text-2xl font-medium">
          {derivation.initial.toFixed(1)}
          <span className="ml-1 text-sm font-normal text-muted">mandays</span>
        </span>
      </div>

      {!dense && (
        <dl className="grid grid-cols-2 border-t border-outline-variant/60 sm:grid-cols-4">
          {(
            [
              ["Stage 1", derivation.stages.STAGE1],
              ["Stage 2", derivation.stages.STAGE2],
              ["Surveillance", derivation.stages.SURVEILLANCE],
              ["Recertification", derivation.stages.RECERTIFICATION],
            ] as const
          ).map(([label, days]) => (
            <div key={label} className="border-r border-outline-variant/60 px-7 py-3.5 last:border-r-0">
              <dt className="eyebrow">{label}</dt>
              <dd className="num mt-0.5 text-lg">{days.toFixed(1)}</dd>
            </div>
          ))}
        </dl>
      )}

      {derivation.warnings.length > 0 && (
        <ul className="border-t border-outline-variant/60 bg-wash-amber px-7 py-4 text-xs leading-relaxed text-pen-amber">
          {derivation.warnings.map((w, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden>·</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
