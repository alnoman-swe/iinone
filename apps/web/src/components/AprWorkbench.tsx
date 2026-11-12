"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Sparkle, X } from "@/components/icons";
import { computeAudit, ADJUSTMENTS, TABLES } from "@iinone/core/manday";
import { computeFees, type FeeInput } from "@iinone/core/manday/fees";
import type { AuditInput, Override, SchemeId } from "@iinone/core/manday/types";
import type { SchemeTable } from "@iinone/core/manday/tables";
import { APR_STATUSES, SCHEME_NAMES } from "@iinone/core/domain";
import type { FormData } from "@iinone/core/forms";
import { suggestApr } from "@iinone/core/bridge";
import { saveApr } from "@/app/actions";
import { Derivation } from "@/components/Derivation";
import { fmtMoney, Spinner, STATUS_PEN, Tag } from "@/components/ui";
import { FAILED } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";

const SCHEME_IDS = Object.keys(TABLES) as SchemeId[];
const OVERRIDE_TARGETS: { value: Override["target"]; label: string }[] = [
  { value: "TOTAL", label: "Initial audit total" },
  { value: "STAGE1", label: "Stage 1" },
  { value: "STAGE2", label: "Stage 2" },
  { value: "SURVEILLANCE", label: "Surveillance" },
  { value: "RECERTIFICATION", label: "Recertification" },
];

export function AprWorkbench({
  cycleId,
  sites,
  initialInput,
  initialFees,
  status,
  canEdit,
  actorName,
  application,
  actions,
  tables,
}: {
  cycleId: string;
  sites: { id: string; name: string; employees: number; isHeadOffice: boolean; temporary: boolean }[];
  initialInput: AuditInput;
  initialFees: FeeInput;
  status: string;
  canEdit: boolean;
  /** Who is signing any override entered here. */
  actorName: string;
  /** The submitted application's answers, if any — the source of the suggestions. */
  application: FormData | null;
  /** Approval controls, rendered server-side and dropped into the summary bar. */
  actions?: ReactNode;
  /**
   * Baseline duration tables merged with this certification body's sign-off and
   * overrides. Resolved on the server and passed down, because the workbench
   * recomputes on every keystroke and must not disagree with what will be saved.
   */
  tables: Record<SchemeId, SchemeTable>;
}) {
  const [input, setInput] = useState<AuditInput>({ ...initialInput, sites });
  const [fees, setFees] = useState<FeeInput>(initialFees);
  const [pending, start] = useTransition();
  const [state, setState] = useState<"clean" | "dirty" | "saved">("clean");
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();
  const [dismissed, setDismissed] = useState<string[]>([]);

  const derivation = useMemo(() => computeAudit(input, tables), [input, tables]);
  const schedule = useMemo(() => computeFees(derivation, fees), [derivation, fees]);

  const employees = sites.filter((s) => !s.temporary).reduce((n, s) => n + s.employees, 0);
  const suggestions = useMemo(
    () =>
      application
        ? suggestApr(application, employees).filter((s) => !s.applied(input) && !dismissed.includes(s.id))
        : [],
    [application, employees, input, dismissed],
  );

  const patch = (p: Partial<AuditInput>) => {
    setInput((prev) => ({ ...prev, ...p }));
    setState("dirty");
  };

  const toggleScheme = (id: SchemeId) =>
    patch({
      schemes: input.schemes.some((s) => s.scheme === id)
        ? input.schemes.filter((s) => s.scheme !== id)
        : [...input.schemes, { scheme: id }],
    });

  const toggleAdjustment = (code: string) =>
    patch({
      adjustments: input.adjustments.includes(code)
        ? input.adjustments.filter((c) => c !== code)
        : [...input.adjustments, code],
    });

  const setOverride = (i: number, o: Partial<Override>) =>
    patch({ overrides: (input.overrides ?? []).map((x, j) => (j === i ? { ...x, ...o } : x)) });

  const save = () =>
    start(async () => {
      try {
        const refused = await saveApr(cycleId, input, fees);
        if (refused) return setError(refused.error);
        setState("saved");
        setError(null);
        notify("Programme saved");
      } catch (e) {
        console.error(e);
        setError(FAILED);
      }
    });

  const reductions = ADJUSTMENTS.filter((a) => a.percent < 0);
  const increases = ADJUSTMENTS.filter((a) => a.percent > 0);
  const cycleDays = schedule.years.reduce((n, y) => n + y.mandays, 0);
  const scope = input.schemes.map((s) => SCHEME_NAMES[s.scheme]).join(" + ");
  const effective = input.effectiveEmployees;

  const saveLabel = pending
    ? "Saving…"
    : status === "APPROVED"
      ? "Save as new version"
      : "Save draft";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/*
        The readout. Inputs run for two screens, so what the page is currently
        saying — scope, days, money, and whether it is saved — rides along at
        the top with the two buttons that act on it.
      */}
      <div className="no-print sticky top-24 z-10 lg:top-2 lg:col-span-2">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-outline-variant bg-surface-container/95 px-4 py-3 backdrop-blur-sm">
          <div className="min-w-0 max-w-[22rem] flex-1">
            <div className="eyebrow">In scope</div>
            <div className="truncate text-sm font-medium">{scope || "No standards selected"}</div>
            <div className="stamp">
              {sites.length} site{sites.length === 1 ? "" : "s"} ·{" "}
              {effective ? `${effective.value} effective of ${employees}` : `${employees} employees`} ·{" "}
              {input.shifts.count} shift{input.shifts.count === 1 ? "" : "s"}
            </div>
          </div>

          {(
            [
              ["Initial audit", `${derivation.initial.toFixed(1)} d`, "Stage 1 + Stage 2"],
              ["Three-year", `${cycleDays.toFixed(1)} d`, "All five visits"],
              ["Cycle fee", fmtMoney(schedule.total, schedule.currency), "Before tax"],
            ] as const
          ).map(([label, value, note]) => (
            <div key={label}>
              <div className="eyebrow">{label}</div>
              <div className="num text-base font-semibold">{value}</div>
              <div className="stamp">{note}</div>
            </div>
          ))}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {derivation.warnings.length > 0 && (
              <Tag pen="amber">{derivation.warnings.length} to check</Tag>
            )}
            <Tag pen={STATUS_PEN[status] ?? "muted"}>{APR_STATUSES[status as keyof typeof APR_STATUSES] ?? status}</Tag>
            {state === "dirty" && <span role="status" className="text-xs text-pen-amber">Unsaved changes</span>}
            {state === "saved" && <span role="status" className="text-xs text-pen-green">Saved</span>}
            {!canEdit && <span className="stamp">Read only — {status === "APPROVED" ? "an approved programme is fixed" : "scheme managers edit the programme"}</span>}
            {canEdit && (
              <button className="btn btn-sm" onClick={save} disabled={pending} aria-busy={pending}>
                {pending && <Spinner />}
                {saveLabel}
              </button>
            )}
            {/* Approval acts on the saved version, never on what is only on screen. */}
            {state === "dirty" ? (
              <span className="text-xs text-muted">Save before approving</span>
            ) : (
              actions
            )}
          </div>
          {error && <p role="alert" className="w-full text-xs text-pen-red">{error}</p>}
        </div>
      </div>

      <div className="space-y-6">
        {canEdit && suggestions.length > 0 && (
          <section className="panel border-l-4 border-l-pen-blue">
            <div className="panel-head">
              <h2 className="panel-title flex items-center gap-2">
                <Sparkle size={15} className="text-pen-blue" aria-hidden />
                From the application
              </h2>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => patch(suggestions.reduce((i, s) => s.apply(i), input))}
              >
                Apply all
              </button>
            </div>
            <ul className="divide-y divide-outline-variant">
              {suggestions.map((s) => (
                <li key={s.id} className="flex items-start gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{s.label}</div>
                    <div className="text-xs text-muted">{s.because}</div>
                  </div>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => patch(s.apply(input))}>
                    Apply
                  </button>
                  <button
                    type="button"
                    className="stamp px-1 hover:text-ink"
                    aria-label={`Dismiss: ${s.label}`}
                    onClick={() => setDismissed([...dismissed, s.id])}
                  >
                    <X size={13} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <p className="help px-4 py-2">
              Suggestions, not decisions. The scheme manager is accountable for the duration under IAF
              MD 5; each one applies only when you say so.
            </p>
          </section>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Standards in scope</h2>
            <span className="stamp">IAF MD 5 · MD 11 · MD 22</span>
          </div>
          <div className="grid gap-px bg-hairline sm:grid-cols-2">
            {SCHEME_IDS.map((id) => {
              const on = input.schemes.some((s) => s.scheme === id);
              return (
                <label
                  key={id}
                  className={`flex cursor-pointer items-start gap-2.5 bg-panel px-3 py-2.5 ${on ? "bg-wash-blue" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!canEdit}
                    onChange={() => toggleScheme(id)}
                    className="mt-0.5 accent-primary"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{SCHEME_NAMES[id]}</span>
                    <span className="stamp">
                      {tables[id].rule}
                      {!tables[id].verified && <span className="text-pen-amber"> · unverified</span>}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          {input.schemes.some((s) => s.scheme === "ISO22000") && (
            <div className="bg-ground px-3 py-3">
              <label className="label" htmlFor="haccp">
                Distinct HACCP studies
              </label>
              <input
                id="haccp"
                type="number"
                min={1}
                className="input w-28"
                disabled={!canEdit}
                value={input.schemes.find((s) => s.scheme === "ISO22000")?.haccpStudies ?? 1}
                onChange={(e) =>
                  patch({
                    schemes: input.schemes.map((s) =>
                      s.scheme === "ISO22000"
                        ? { ...s, haccpStudies: Number(e.target.value) }
                        : s,
                    ),
                  })
                }
              />
              <p className="help mt-1">Each adds half a day beyond the first.</p>
            </div>
          )}

          {input.schemes.length > 1 && (
            <div className="bg-ground px-3 py-3">
              <label className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={input.integrated}
                  disabled={!canEdit}
                  onChange={(e) => patch({ integrated: e.target.checked })}
                  className="accent-primary"
                />
                <span className="text-sm font-medium">Combined (integrated) audit</span>
              </label>
              {input.integrated && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={5}
                    disabled={!canEdit}
                    value={input.integrationPercent ?? 20}
                    onChange={(e) => patch({ integrationPercent: Number(e.target.value) })}
                    className="flex-1 accent-primary"
                  />
                  <span className="num w-14 text-right text-sm">
                    −{input.integrationPercent ?? 20}%
                  </span>
                </div>
              )}
              <p className="help mt-1">
                Applied to the combined figure, never taking it below the largest single standard.
              </p>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Sites, personnel and shifts</h2>
            <span className="stamp">{employees} on the sites</span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col" className="text-right">Employees</th>
                <th scope="col">Role</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id}>
                  <td className="font-sans">{s.name}</td>
                  <td className="text-right">{s.employees}</td>
                  <td>
                    {s.temporary ? (
                      <Tag pen="muted">Temporary</Tag>
                    ) : s.isHeadOffice ? (
                      <Tag pen="blue">Head office</Tag>
                    ) : (
                      <Tag pen="muted">Satellite</Tag>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* IAF MD 5 §5: the table is entered with effective personnel, not payroll. */}
          <div className="border-t border-outline-variant bg-ground px-3 py-3">
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                checked={!!effective}
                disabled={!canEdit}
                onChange={(e) =>
                  patch({
                    effectiveEmployees: e.target.checked
                      ? { value: effective?.value ?? employees, justification: effective?.justification ?? "" }
                      : undefined,
                  })
                }
                className="accent-primary"
              />
              <span className="text-sm font-medium">Effective personnel differs from the site headcount</span>
            </label>
            {effective && (
              <div className="mt-2 grid gap-2 sm:grid-cols-[120px_1fr]">
                <div>
                  <label className="label text-xs" htmlFor="effective">
                    Effective (FTE)
                  </label>
                  <input
                    id="effective"
                    type="number"
                    min={1}
                    className="input"
                    disabled={!canEdit}
                    value={effective.value}
                    onChange={(e) =>
                      patch({ effectiveEmployees: { ...effective, value: Number(e.target.value) } })
                    }
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor="effective-why">
                    Basis (required)
                  </label>
                  <input
                    id="effective-why"
                    className="input"
                    disabled={!canEdit}
                    placeholder="e.g. 234 FTE per payroll summary; 26 canteen and security staff outside scope"
                    value={effective.justification}
                    onChange={(e) =>
                      patch({ effectiveEmployees: { ...effective, justification: e.target.value } })
                    }
                  />
                </div>
                <p className="help sm:col-span-2">
                  Part-time and seasonal staff pro rata; staff outside the scope excluded. Without a
                  basis the site headcount is used and the derivation says so.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-4 border-t border-outline-variant bg-ground px-3 py-3">
            <div>
              <label className="label" htmlFor="shifts">
                Shifts
              </label>
              <input
                id="shifts"
                type="number"
                min={1}
                max={5}
                className="input w-24"
                disabled={!canEdit}
                value={input.shifts.count}
                onChange={(e) =>
                  patch({ shifts: { ...input.shifts, count: Number(e.target.value) } })
                }
              />
            </div>
            <label className="flex items-center gap-2 pb-2">
              <input
                type="checkbox"
                checked={input.shifts.identical}
                disabled={!canEdit}
                onChange={(e) =>
                  patch({ shifts: { ...input.shifts, identical: e.target.checked } })
                }
                className="accent-primary"
              />
              <span className="text-sm">Identical activities and controls on every shift</span>
            </label>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Duration factors</h2>
            <span className="stamp">Reductions capped at 30%</span>
          </div>
          <div className="grid gap-px bg-hairline md:grid-cols-2">
            <div className="bg-panel p-3">
              <div className="eyebrow mb-2 text-pen-blue">Reduce</div>
              <ul className="space-y-1.5">
                {reductions.map((a) => (
                  <li key={a.code}>
                    <label className="flex cursor-pointer items-start gap-2 text-sm" title={a.rule}>
                      <input
                        type="checkbox"
                        checked={input.adjustments.includes(a.code)}
                        disabled={!canEdit}
                        onChange={() => toggleAdjustment(a.code)}
                        className="mt-0.5 accent-primary"
                      />
                      <span className="flex-1">{a.label}</span>
                      <span className="num text-pen-blue">{a.percent}%</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-panel p-3">
              <div className="eyebrow mb-2 text-pen-red">Increase</div>
              <ul className="space-y-1.5">
                {increases.map((a) => (
                  <li key={a.code}>
                    <label className="flex cursor-pointer items-start gap-2 text-sm" title={a.rule}>
                      <input
                        type="checkbox"
                        checked={input.adjustments.includes(a.code)}
                        disabled={!canEdit}
                        onChange={() => toggleAdjustment(a.code)}
                        className="mt-0.5 accent-error"
                      />
                      <span className="flex-1">{a.label}</span>
                      <span className="num text-pen-red">+{a.percent}%</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Manual overrides</h2>
            <span className="stamp">Every one is printed in the derivation</span>
          </div>
          {(input.overrides ?? []).length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted">
              None. Use an override only where the tables cannot express the case — a shared parent
              system, a scheme committee ruling — and say why. An override without a justification
              is ignored by the calculation.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {(input.overrides ?? []).map((o, i) => (
                <li key={i} className="grid gap-2 px-4 py-3 sm:grid-cols-[170px_100px_1fr_auto]">
                  <select
                    className="input input-dense"
                    aria-label="Override target"
                    disabled={!canEdit}
                    value={o.target}
                    onChange={(e) => setOverride(i, { target: e.target.value as Override["target"] })}
                  >
                    {OVERRIDE_TARGETS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    className="input input-dense"
                    aria-label="Days"
                    disabled={!canEdit}
                    value={o.value}
                    onChange={(e) => setOverride(i, { value: Number(e.target.value) })}
                  />
                  <input
                    className="input input-dense"
                    aria-label="Justification"
                    placeholder="Justification (required)"
                    disabled={!canEdit}
                    value={o.justification}
                    onChange={(e) => setOverride(i, { justification: e.target.value })}
                  />
                  <button
                    type="button"
                    className="stamp px-1 hover:text-pen-red"
                    aria-label="Remove override"
                    disabled={!canEdit}
                    onClick={() => patch({ overrides: (input.overrides ?? []).filter((_, j) => j !== i) })}
                  >
                    ✕
                  </button>
                  <span className="stamp sm:col-span-4">Signed {o.by}</span>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="bg-ground p-2">
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() =>
                  patch({
                    overrides: [
                      ...(input.overrides ?? []),
                      { target: "TOTAL", value: derivation.initial || 1, by: actorName, justification: "" },
                    ],
                  })
                }
              >
                Add override
              </button>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Rates</h2>
            <span className="stamp">{fees.currency}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3">
            {(
              [
                ["dayRate", "Audit day rate"],
                ["travelDaysPerVisit", "Travel days / visit"],
                ["travelDayRate", "Travel day rate"],
                ["expensesPerVisit", "Expenses / visit"],
                ["annualFee", "Annual fee"],
                ["applicationFee", "Application fee"],
                ["certificateFee", "Certificate fee"],
                ["annualIncreasePercent", "Indexation %"],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="label text-xs" htmlFor={key}>
                  {label}
                </label>
                <input
                  id={key}
                  type="number"
                  className="input"
                  disabled={!canEdit}
                  value={fees[key] ?? 0}
                  onChange={(e) => {
                    setFees({ ...fees, [key]: Number(e.target.value) });
                    setState("dirty");
                  }}
                />
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="space-y-4 lg:sticky lg:top-28 lg:self-start">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Derivation</h2>
            <Tag pen={status === "APPROVED" ? "green" : "muted"}>{APR_STATUSES[status as keyof typeof APR_STATUSES] ?? status}</Tag>
          </div>
          <Derivation derivation={derivation} />
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Fee schedule</h2>
            <span className="stamp">Three-year cycle</span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Activity</th>
                <th scope="col" className="text-right">Days</th>
                <th scope="col" className="text-right">Fee</th>
              </tr>
            </thead>
            <tbody>
              {schedule.years.map((y, i) => (
                <tr key={i}>
                  <td>{y.year}</td>
                  <td className="font-sans">{y.label}</td>
                  <td className="text-right">{y.mandays.toFixed(1)}</td>
                  <td className="text-right">{fmtMoney(y.total, schedule.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-baseline justify-between border-t border-outline-variant px-6 py-4">
            <span className="eyebrow">Cycle total</span>
            <span className="num text-xl font-medium">
              {fmtMoney(schedule.total, schedule.currency)}
            </span>
          </div>
        </section>

        {canEdit && (
          <p className="help no-print">
            Saving keeps this a draft. The Scheme Manager approves it, and the proposal is then
            generated from the approved figures — an approved programme is frozen, so a later edit
            opens the next version.
          </p>
        )}
      </div>
    </div>
  );
}
