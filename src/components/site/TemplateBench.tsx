"use client";

import { useState } from "react";
import { GripVertical, Plus, X } from "lucide-react";

import { FIELD_TYPES, type Field } from "@/lib/forms";

/*
  The user's own stated worry, answered on the page.

  Certification documents are long, they change, and in a Word shop every
  change is a retype. In IINONE a form is a row: a `FormTemplate` holding a
  schema, rendered by one renderer. So editing the template on the left
  redraws the form on the right, and that is the entire deployment process.

  The left pane below is a toy of the real builder — enough to show the
  causality. The conditional field is the part worth watching: it belongs to
  the schema, not to a component, so nobody wrote an `if` to make it appear.
*/

const CORE: Field[] = [
  { id: "org", label: "Legal entity name", type: "text", required: true },
  { id: "employees", label: "Effective employees", type: "number", required: true, unit: "FTE" },
];

const OPTIONAL: Field[] = [
  {
    id: "scope",
    label: "Scope of certification",
    type: "textarea",
    required: true,
    help: "As it will be printed on the certificate.",
  },
  {
    id: "shifts",
    label: "Operates more than one shift",
    type: "boolean",
  },
  {
    id: "shiftCount",
    label: "Number of shifts",
    type: "number",
    help: "Drives the IAF MD 5 §9.1.2 uplift.",
    visibleWhen: { field: "shifts", in: [true] },
  },
  {
    id: "outsourced",
    label: "Outsourced processes",
    type: "multiselect",
    options: ["Design", "Manufacturing", "Calibration", "Transport", "None"],
  },
  {
    id: "legal",
    label: "Applicable legal requirements",
    type: "table",
    columns: [
      { id: "ref", label: "Instrument", type: "text" },
      { id: "note", label: "How it applies", type: "text" },
    ],
  },
];

export function TemplateBench() {
  const [chosen, setChosen] = useState(["scope", "shifts", "shiftCount"]);
  const [shifts, setShifts] = useState(false);

  const fields = [...CORE, ...OPTIONAL.filter((f) => chosen.includes(f.id))];
  const shown = fields.filter((f) => !f.visibleWhen || shifts);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      {/* -- Template: what a row in FormTemplate holds -------------------- */}
      <div className="panel">
        <div className="panel-head !pb-3">
          <h3 className="panel-title">Template</h3>
          <span className="site-clause text-muted">version 3</span>
        </div>

        <ul className="space-y-1.5 px-4 pb-3">
          {fields.map((f) => (
            <li
              key={f.id}
              className="site-rise flex items-center gap-2 rounded-lg border border-outline-variant bg-charcoal-25 px-2.5 py-2"
            >
              <GripVertical size={14} className="shrink-0 text-outline" aria-hidden />
              <span className="truncate text-[0.8125rem] font-medium text-ink">{f.label}</span>
              <span className="site-clause ml-auto shrink-0 rounded-xs bg-charcoal-100 px-1.5 py-0.5 text-charcoal-700">
                {FIELD_TYPES[f.type]}
              </span>
              {CORE.some((c) => c.id === f.id) ? (
                <span className="w-5 shrink-0" />
              ) : (
                <button
                  type="button"
                  onClick={() => setChosen(chosen.filter((id) => id !== f.id))}
                  className="shrink-0 rounded-xs p-0.5 text-outline transition-colors hover:bg-error-container hover:text-error"
                  aria-label={`Remove ${f.label} from the template`}
                >
                  <X size={14} strokeWidth={2.5} />
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="border-t border-outline-variant px-4 py-3">
          <p className="site-eyebrow mb-2 text-muted">Add a field</p>
          <div className="flex flex-wrap gap-1.5">
            {OPTIONAL.filter((f) => !chosen.includes(f.id)).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setChosen([...chosen, f.id])}
                className="inline-flex items-center gap-1 rounded-md border border-outline-variant px-2 py-1 text-[0.6875rem] font-semibold text-muted transition-colors hover:border-primary hover:bg-forest-100 hover:text-primary"
              >
                <Plus size={11} strokeWidth={3} aria-hidden />
                {f.label}
              </button>
            ))}
            {chosen.length === OPTIONAL.length && (
              <span className="site-clause text-muted">Every field is in the template.</span>
            )}
          </div>
        </div>
      </div>

      {/* -- The form every auditor actually fills in ---------------------- */}
      <div className="panel">
        <div className="panel-head !pb-3">
          <h3 className="panel-title">Application form — Acme Foods Ltd</h3>
          <span className="site-clause text-pen-green">live</span>
        </div>

        <div className="space-y-4 px-6 pb-6">
          {shown.map((f) => (
            <div key={f.id} className="site-rise">
              <label className="label" htmlFor={`demo-${f.id}`}>
                {f.label}
                {f.required && <span className="ml-1 text-error">*</span>}
                {f.unit && <span className="ml-1 font-normal text-muted">({f.unit})</span>}
              </label>
              <Render field={f} shifts={shifts} setShifts={setShifts} />
              {f.help && <p className="help mt-1">{f.help}</p>}
            </div>
          ))}

          <p className="site-clause border-t border-outline-variant pt-4 text-muted">
            {shown.length} fields rendered from the schema. No component was written for any of
            them.
          </p>
        </div>
      </div>
    </div>
  );
}

function Render({
  field,
  shifts,
  setShifts,
}: {
  field: Field;
  shifts: boolean;
  setShifts: (v: boolean) => void;
}) {
  const id = `demo-${field.id}`;

  if (field.type === "boolean") {
    return (
      <label className="flex cursor-pointer items-center gap-2.5">
        <input
          id={id}
          type="checkbox"
          checked={shifts}
          onChange={(e) => setShifts(e.target.checked)}
          className="h-4 w-4 cursor-pointer accent-primary"
        />
        <span className="text-sm text-ink">Yes — the site runs multiple shifts</span>
      </label>
    );
  }

  if (field.type === "textarea") {
    return (
      <textarea
        id={id}
        className="input"
        rows={2}
        defaultValue="Manufacture and packing of chilled ready meals."
      />
    );
  }

  if (field.type === "multiselect") {
    return (
      <div className="flex flex-wrap gap-1.5">
        {field.options?.map((o) => (
          <span
            key={o}
            className="rounded-md border border-outline-variant px-2 py-1 text-[0.6875rem] font-semibold text-muted"
          >
            {o}
          </span>
        ))}
      </div>
    );
  }

  if (field.type === "table") {
    return (
      <div className="overflow-hidden rounded-lg border border-outline-variant">
        <table className="data">
          <thead>
            <tr>
              {field.columns?.map((c) => (
                <th key={c.id} className="!px-3 !py-1.5">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {field.columns?.map((c) => (
                <td key={c.id} className="!px-3 !py-2 text-muted">
                  —
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <input
      id={id}
      className="input"
      type={field.type === "number" ? "number" : "text"}
      defaultValue={field.id === "org" ? "Acme Foods Ltd" : field.id === "employees" ? 240 : ""}
    />
  );
}
