"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { computeAudit, ADJUSTMENTS, TABLES } from "@/lib/manday";
import { computeFees, type FeeInput } from "@/lib/manday/fees";
import type { AuditInput, SchemeId } from "@/lib/manday/types";
import type { SchemeTable } from "@/lib/manday/tables";
import { SCHEME_NAMES } from "@/lib/domain";
import { saveApr } from "@/app/actions";
import { Derivation } from "@/components/Derivation";
import { fmtMoney, STATUS_PEN, Tag } from "@/components/ui";

const SCHEME_IDS = Object.keys(TABLES) as SchemeId[];

export function AprWorkbench({
  cycleId,
  sites,
  initialInput,
  initialFees,
  status,
  canEdit,
  actions,
  tables,
}: {
  cycleId: string;
  sites: { id: string; name: string; employees: number; isHeadOffice: boolean; temporary: boolean }[];
  initialInput: AuditInput;
  initialFees: FeeInput;
  status: string;
  canEdit: boolean;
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

  const derivation = useMemo(() => computeAudit(input, tables), [input, tables]);
  const schedule = useMemo(() => computeFees(derivation, fees), [derivation, fees]);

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

  const save = () =>
    start(async () => {
      await saveApr(cycleId, input, fees);
      setState("saved");
    });

  const reductions = ADJUSTMENTS.filter((a) => a.percent < 0);
  const increases = ADJUSTMENTS.filter((a) => a.percent > 0);
  const employees = sites.filter((s) => !s.temporary).reduce((n, s) => n + s.employees, 0);
  const cycleDays = schedule.years.reduce((n, y) => n + y.mandays, 0);
  const scope = input.schemes.map((s) => SCHEME_NAMES[s.scheme]).join(" + ");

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
              {sites.length} site{sites.length === 1 ? "" : "s"} · {employees} employees ·{" "}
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
            <Tag pen={STATUS_PEN[status] ?? "muted"}>{status}</Tag>
            {state === "dirty" && <span className="text-xs text-pen-amber">Unsaved changes</span>}
            {state === "saved" && <span className="text-xs text-pen-green">Saved</span>}
            {canEdit && (
              <button className="btn btn-sm" onClick={save} disabled={pending}>
                {saveLabel}
              </button>
            )}
            {actions}
          </div>
        </div>
      </div>

      <div className="space-y-6">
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
                    <span className="stamp">{TABLES[id].rule}</span>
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
            <h2 className="panel-title">Sites and shifts</h2>
            <span className="stamp">{employees} effective employees</span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>Site</th>
                <th className="text-right">Employees</th>
                <th>Role</th>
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
          <div className="flex flex-wrap items-end gap-4 bg-ground px-3 py-3">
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
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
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
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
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
            <Tag pen={status === "APPROVED" ? "green" : "muted"}>{status}</Tag>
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
                <th>Year</th>
                <th>Activity</th>
                <th className="text-right">Days</th>
                <th className="text-right">Fee</th>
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
          <p className="help">
            Saving keeps this a draft. The Scheme Manager approves it, and the proposal is then
            generated from the approved figures — an approved programme is frozen, so a later edit
            opens the next version.
          </p>
        )}
      </div>
    </div>
  );
}
