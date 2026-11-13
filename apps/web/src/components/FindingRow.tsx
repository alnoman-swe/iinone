"use client";

import { useState } from "react";
import { updateFinding } from "@/app/actions";
import { FINDING_STATES, FINDING_TYPES } from "@iinone/core/domain";
import { fmtDate, FINDING_PEN, STATUS_PEN, Tag } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";

export type FindingView = {
  id: string;
  reference: string;
  clause: string;
  type: string;
  status: string;
  description: string;
  evidence: string;
  correction: string;
  rootCause: string;
  correctiveAction: string;
  dueDate: string | null;
  /** Computed on the server against the office's date (todayIn(bodyZone)). */
  overdue: boolean;
};

export function FindingRow({ finding: f }: { finding: FindingView }) {
  const [open, setOpen] = useState(false);
  const overdue = f.overdue;

  return (
    <li className="px-6 py-4">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-baseline gap-3 text-left"
      >
        <span className="num shrink-0 text-xs text-muted">{f.reference}</span>
        <Tag pen={FINDING_PEN[f.type] ?? "muted"}>
          {FINDING_TYPES[f.type as keyof typeof FINDING_TYPES] ?? f.type}
        </Tag>
        <span className="min-w-0 flex-1 text-sm">{f.description}</span>
        <Tag pen={STATUS_PEN[f.status] ?? "muted"}>
          {FINDING_STATES[f.status as keyof typeof FINDING_STATES] ?? f.status}
        </Tag>
      </button>

      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 pl-[52px]">
        {f.clause && <span className="stamp">{f.clause}</span>}
        {f.dueDate && (
          <span className={`stamp ${overdue ? "text-pen-red" : ""}`}>
            Due {fmtDate(f.dueDate)}
            {overdue ? " · overdue" : ""}
          </span>
        )}
      </div>

      {open && (
        <ActionForm action={updateFinding.bind(null, f.id)} success={`${f.reference} updated`} keep className="mt-3 grid gap-3 border-l-2 border-outline-variant pl-4">
          {f.evidence && (
            <p className="text-sm text-muted">
              <span className="eyebrow mr-2">Evidence</span>
              {f.evidence}
            </p>
          )}
          <div>
            <label className="label" htmlFor={`correction-${f.id}`}>
              Correction — what was done immediately
            </label>
            <textarea id={`correction-${f.id}`} name="correction" className="input" defaultValue={f.correction} />
          </div>
          <div>
            <label className="label" htmlFor={`rootCause-${f.id}`}>
              Root cause
            </label>
            <textarea id={`rootCause-${f.id}`} name="rootCause" className="input" defaultValue={f.rootCause} />
          </div>
          <div>
            <label className="label" htmlFor={`correctiveAction-${f.id}`}>
              Corrective action — what stops it recurring
            </label>
            <textarea
              id={`correctiveAction-${f.id}`}
              name="correctiveAction"
              className="input"
              defaultValue={f.correctiveAction}
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="label" htmlFor={`status-${f.id}`}>
                Status
              </label>
              <select id={`status-${f.id}`} name="status" className="input" defaultValue={f.status}>
                {Object.entries(FINDING_STATES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <Submit busyText="Saving…">Save</Submit>
          </div>
        </ActionForm>
      )}
    </li>
  );
}
