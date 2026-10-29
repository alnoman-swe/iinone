"use client";

import { useMemo, useState } from "react";

import {
  ADJUSTMENTS,
  computeAudit,
  sampleSize,
  type SchemeId,
  type Site,
  type Step,
} from "@iinone/core/manday";
import { computeFees } from "@iinone/core/manday/fees";
import { SCHEME_NAMES } from "@iinone/core/domain";

/*
  The same engine the product quotes from, wired to a set of dials.

  Nothing here is a mock-up of a calculation: this imports `computeAudit` from
  `src/lib/manday` and renders the `Derivation.steps` it returns. The point of
  showing the working on a marketing page is that showing the working is the
  product — an accreditation assessor asks why a quote said nine days, and this
  is the answer, with the clause beside every line.
*/

const SCHEMES: SchemeId[] = ["ISO9001", "ISO14001", "ISO45001", "ISO22000", "ISO27001", "ISO20000"];

/*
  Enough of the ± list to feel like the real thing, not the whole fourteen.
  The chip is a handle; the full wording and the clause live in its tooltip.
*/
const OFFERED: [code: string, short: string][] = [
  ["MATURE_SYSTEM", "Mature system"],
  ["REPETITIVE", "Repetitive work"],
  ["REMOTE_ICT", "Remote by ICT"],
  ["REGULATED", "Highly regulated"],
  ["LANGUAGES", "Interpreters"],
  ["DESIGN_ACTIVITY", "Design in scope"],
];

const DAY_RATE = 1100;

const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function DerivationMachine() {
  const [employees, setEmployees] = useState(240);
  const [siteCount, setSiteCount] = useState(3);
  const [schemes, setSchemes] = useState<SchemeId[]>(["ISO9001", "ISO22000"]);
  const [adjustments, setAdjustments] = useState<string[]>(["MATURE_SYSTEM"]);
  const [integrated, setIntegrated] = useState(true);

  const result = useMemo(() => {
    const per = Math.max(1, Math.round(employees / siteCount));
    const sites: Site[] = Array.from({ length: siteCount }, (_, i) => ({
      id: `s${i}`,
      name: i === 0 ? "Head office" : `Satellite ${i}`,
      employees: per,
      isHeadOffice: i === 0,
    }));

    const derivation = computeAudit({
      schemes: schemes.map((scheme) => ({ scheme })),
      sites,
      shifts: { count: 1, identical: true },
      adjustments,
      integrated,
    });

    const fees = computeFees(derivation, {
      currency: "USD",
      dayRate: DAY_RATE,
      travelDaysPerVisit: 0.5,
      travelDayRate: DAY_RATE / 2,
      expensesPerVisit: 400,
      annualFee: 900,
      applicationFee: 500,
      certificateFee: 350,
      annualIncreasePercent: 3,
    });

    return { derivation, fees };
  }, [employees, siteCount, schemes, adjustments, integrated]);

  const { derivation, fees } = result;

  const groups: { title: string; total: number; steps: Step[] }[] = [
    ...derivation.perScheme.map((d) => ({
      title: SCHEME_NAMES[d.scheme!],
      total: d.initial,
      steps: d.steps,
    })),
    // Only worth its own block when combining actually did something.
    ...(derivation.steps.length > 1
      ? [{ title: "Combined programme", total: derivation.initial, steps: derivation.steps }]
      : []),
  ];

  const peak = Math.max(
    ...groups.flatMap((g) => g.steps.map((s) => Math.max(s.from, s.to))),
    1,
  );

  const toggle = <T,>(list: T[], value: T, set: (next: T[]) => void, min = 0) => {
    const next = list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
    if (next.length >= min) set(next);
  };

  return (
    <div className="grid gap-px overflow-hidden rounded-2xl border border-forest-800 bg-forest-800 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      {/* ---------------------------------------------------------------- */}
      {/* The dials */}
      {/* ---------------------------------------------------------------- */}
      <div className="site-machine min-w-0 space-y-7 p-6">
        <Dial
          label="Effective employees"
          value={employees.toLocaleString()}
          hint="Combined across all permanent sites"
        >
          <input
            type="range"
            min={5}
            max={1500}
            step={5}
            value={employees}
            onChange={(e) => setEmployees(Number(e.target.value))}
            aria-label="Effective employees"
            className="w-full cursor-pointer accent-mint-300"
          />
        </Dial>

        <Dial
          label="Permanent sites"
          value={siteCount === 1 ? "Single site" : `${siteCount} sites`}
          hint={
            siteCount === 1
              ? "Single site — nothing to sample"
              : `Head office plus ${sampleSize(siteCount - 1)} of ${siteCount - 1} satellites`
          }
        >
          <input
            type="range"
            min={1}
            max={12}
            step={1}
            value={siteCount}
            onChange={(e) => setSiteCount(Number(e.target.value))}
            aria-label="Permanent sites"
            className="w-full cursor-pointer accent-mint-300"
          />
        </Dial>

        <Dial label="Standards in scope" value={`${schemes.length} of 6`}>
          <div className="flex flex-wrap gap-1.5">
            {SCHEMES.map((s) => (
              <Chip
                key={s}
                on={schemes.includes(s)}
                onClick={() => toggle(schemes, s, setSchemes, 1)}
              >
                {SCHEME_NAMES[s]}
              </Chip>
            ))}
          </div>
        </Dial>

        <Dial label="Scheme manager's ± adjustments" value={`${adjustments.length} applied`}>
          <div className="flex flex-wrap gap-1.5">
            {OFFERED.map(([code, short]) => {
              const a = ADJUSTMENTS.find((x) => x.code === code)!;
              return (
                <Chip
                  key={code}
                  on={adjustments.includes(code)}
                  onClick={() => toggle(adjustments, code, setAdjustments)}
                  title={`${a.label} — ${a.rule}`}
                >
                  {a.percent > 0 ? `+${a.percent}%` : `${a.percent}%`} {short}
                </Chip>
              );
            })}
          </div>
        </Dial>

        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={integrated}
            onChange={(e) => setIntegrated(e.target.checked)}
            className="mt-0.5 h-4 w-4 cursor-pointer accent-mint-300"
          />
          <span>
            <span className="block text-sm font-semibold text-cream-100">
              Integrated management system
            </span>
            <span className="site-clause block text-forest-300">
              IAF MD 11:2019 §6.3 — needs 2+ standards
            </span>
          </span>
        </label>

        {/*
          Where the days land commercially. The proposal a client signs is this
          table, so the dials above are never abstract.
        */}
        <div className="border-t border-forest-800 pt-5">
          <p className="site-eyebrow text-forest-300">Priced schedule</p>
          <table className="mt-3 w-full">
            <tbody>
              {fees.years.map((y) => (
                <tr key={y.label} className="border-b border-forest-800 last:border-0">
                  <td className="py-1.5 pr-2 text-[0.8125rem] text-cream-100">{y.label}</td>
                  <td className="num py-1.5 pr-2 text-right text-[0.8125rem] text-forest-300">
                    {y.mandays}d
                  </td>
                  <td className="num py-1.5 text-right text-[0.8125rem] font-semibold text-cream-100">
                    {money(y.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="site-clause mt-2 text-forest-300">
            At {money(DAY_RATE)}/day, plus travel, expenses and the annual fee.
          </p>
        </div>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* The working */}
      {/* ---------------------------------------------------------------- */}
      <div className="site-machine site-grid min-w-0 p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="site-eyebrow text-mint-300">Initial certification audit</div>
            <div className="num mt-1 font-display text-5xl font-semibold leading-none text-cream-100">
              {derivation.initial}
              <span className="ml-2 text-xl font-medium text-forest-300">auditor days</span>
            </div>
          </div>
          <div className="text-right">
            <div className="site-eyebrow text-forest-300">Three-year programme</div>
            <div className="num mt-1 font-display text-2xl font-semibold text-mint-300">
              {money(fees.total)}
            </div>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-forest-800 bg-forest-800 sm:grid-cols-4">
          {(
            [
              ["Stage 1", derivation.stages.STAGE1],
              ["Stage 2", derivation.stages.STAGE2],
              ["Surveillance", derivation.stages.SURVEILLANCE],
              ["Recertification", derivation.stages.RECERTIFICATION],
            ] as const
          ).map(([label, days]) => (
            <div key={label} className="site-machine px-3 py-2.5">
              <dt className="site-clause text-forest-300">{label}</dt>
              <dd className="num font-display text-lg font-semibold text-cream-100">{days}d</dd>
            </div>
          ))}
        </dl>

        {/* The tape. One line per rule, in the order the engine applied them. */}
        <div className="mt-6 space-y-5">
          {groups.map((group) => (
            <section key={group.title}>
              <div className="flex items-baseline justify-between gap-3 border-b border-forest-800 pb-1.5">
                <h3 className="site-eyebrow text-mint-300">{group.title}</h3>
                <span className="num font-display text-sm font-semibold text-cream-100">
                  {group.total}d
                </span>
              </div>

              <ol className="mt-3 space-y-2.5">
                {group.steps.map((step, i) => {
                  const delta = step.to - step.from;
                  const base = step.op === "base";
                  return (
                    <li key={i} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] gap-3">
                      <span className="num pt-1 text-right text-[0.6875rem] font-semibold text-forest-300">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          <span className="text-sm text-cream-100">{step.label}</span>
                          <span className="site-clause ml-auto whitespace-nowrap text-forest-300">
                            {step.rule}
                          </span>
                          <span
                            className="num w-16 shrink-0 text-right text-sm font-semibold"
                            style={{
                              color:
                                delta < 0
                                  ? "var(--color-warning-container)"
                                  : "var(--color-mint-300)",
                            }}
                          >
                            {base
                              ? `${step.to.toFixed(1)}d`
                              : delta === 0
                                ? `${step.to.toFixed(1)}d`
                                : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)}d`}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-forest-800">
                          <div
                            className="h-full rounded-full bg-mint-300 transition-[width] duration-500 ease-out"
                            style={{ width: `${Math.max(2, (step.to / peak) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>

        {derivation.warnings.length > 0 && (
          <ul className="mt-5 space-y-1.5 border-t border-forest-800 pt-4">
            {derivation.warnings.map((w, i) => (
              <li
                key={i}
                className="site-clause leading-relaxed"
                style={{ color: "var(--color-warning-container)" }}
              >
                ⚠ {w}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Dial({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="site-eyebrow text-forest-300">{label}</span>
        <span className="num font-display text-sm font-semibold text-mint-300">{value}</span>
      </div>
      <div className="mt-2.5">{children}</div>
      {hint && <p className="site-clause mt-1.5 text-forest-300">{hint}</p>}
    </div>
  );
}

function Chip({
  on,
  onClick,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`rounded-md border px-2 py-1 text-[0.6875rem] font-semibold transition-colors duration-150 ${
        on
          ? "border-mint-300 bg-mint-300 text-forest-900"
          : "border-forest-800 text-forest-300 hover:border-forest-600 hover:text-cream-100"
      }`}
    >
      {children}
    </button>
  );
}
