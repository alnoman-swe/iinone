"use client";

import { useMemo, useState, useTransition } from "react";
import {
  completeness,
  missingFields,
  sectionProgress,
  visible,
  type Field,
  type FormData as Data,
  type FormSchema,
} from "@/lib/forms";
import { saveApplication, submitApplication } from "@/app/actions";

export function SchemaForm({
  cycleId,
  schema,
  initialData,
  canEdit,
  submittedAt,
}: {
  cycleId: string;
  schema: FormSchema;
  initialData: Data;
  canEdit: boolean;
  submittedAt: string | null;
}) {
  const [data, setData] = useState<Data>(initialData);
  const [active, setActive] = useState(schema.sections[0].id);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const progress = useMemo(() => sectionProgress(schema, data), [schema, data]);
  const percent = useMemo(() => completeness(schema, data), [schema, data]);
  const missing = useMemo(() => missingFields(schema, data), [schema, data]);
  const section = schema.sections.find((s) => s.id === active)!;

  const set = (id: string, value: unknown) => {
    setData((d) => ({ ...d, [id]: value }));
    setDirty(true);
  };

  const persist = () => {
    if (!dirty || !canEdit) return;
    start(async () => {
      await saveApplication(cycleId, data);
      setDirty(false);
    });
  };

  const submit = () =>
    start(async () => {
      await saveApplication(cycleId, data);
      const result = await submitApplication(cycleId);
      setError(result?.error ?? null);
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-[64px] lg:self-start">
        <div className="panel">
          <div className="panel-head">
            <span className="eyebrow">Sections</span>
            <span className="num text-sm">{percent}%</span>
          </div>
          <div className="h-1 bg-ground">
            <div
              className="h-full bg-pen-blue transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
          <nav>
            {progress.map((p) => (
              <button
                key={p.id}
                onClick={() => setActive(p.id)}
                className={`flex w-full items-baseline justify-between gap-2 border-b border-hairline px-3 py-2 text-left text-[13px] last:border-b-0 ${
                  active === p.id ? "bg-wash-blue font-medium" : "hover:bg-paper"
                }`}
              >
                <span className="min-w-0 truncate">{p.title}</span>
                <span
                  className={`num text-[11px] ${p.complete ? "text-pen-green" : "text-muted"}`}
                >
                  {p.done}/{p.total}
                </span>
              </button>
            ))}
          </nav>
        </div>

        {canEdit && (
          <div className="mt-3 space-y-2">
            <button className="btn w-full justify-center" onClick={submit} disabled={pending || missing.length > 0}>
              {pending ? "Working…" : "Submit application"}
            </button>
            {missing.length > 0 && (
              <p className="help">
                {missing.length} required answer{missing.length === 1 ? "" : "s"} still needed
                before this can be submitted.
              </p>
            )}
            {error && <p className="text-xs text-pen-red">{error}</p>}
          </div>
        )}

        {submittedAt && (
          <p className="stamp mt-3">Submitted {new Date(submittedAt).toLocaleDateString("en-GB")}</p>
        )}
      </aside>

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-[15px] font-semibold">{section.title}</h2>
          <span className="stamp">
            {dirty ? "Unsaved" : pending ? "Saving" : "Saved"} · schema {schema.version}
          </span>
        </div>
        {section.intro && (
          <p className="border-b border-hairline bg-paper px-4 py-2.5 text-[13px] text-muted">
            {section.intro}
          </p>
        )}

        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {section.fields.filter((f) => visible(f, data)).map((f) => (
            <div key={f.id} className={f.type === "textarea" || f.type === "multiselect" ? "sm:col-span-2" : ""}>
              <FieldInput
                field={f}
                value={data[f.id]}
                disabled={!canEdit}
                onChange={(v) => set(f.id, v)}
                onBlur={persist}
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function FieldInput({
  field: f,
  value,
  disabled,
  onChange,
  onBlur,
}: {
  field: Field;
  value: unknown;
  disabled: boolean;
  onChange: (v: unknown) => void;
  onBlur: () => void;
}) {
  const common = { id: f.id, disabled, onBlur, className: "input" };

  return (
    <>
      <label className="label" htmlFor={f.id}>
        {f.label}
        {f.required && <span className="ml-1 text-pen-red">*</span>}
        {f.unit && <span className="ml-1 font-normal text-faint">({f.unit})</span>}
      </label>

      {f.type === "textarea" && (
        <textarea {...common} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
      )}

      {(f.type === "text" || f.type === "date") && (
        <input
          {...common}
          type={f.type === "date" ? "date" : "text"}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {f.type === "number" && (
        <input
          {...common}
          type="number"
          value={value === undefined || value === null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      )}

      {f.type === "select" && (
        <select
          {...common}
          value={String(value ?? "")}
          onChange={(e) => {
            onChange(e.target.value);
            onBlur();
          }}
        >
          <option value="">—</option>
          {f.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}

      {f.type === "multiselect" && (
        <div className="flex flex-wrap gap-1.5">
          {f.options?.map((o) => {
            const list = Array.isArray(value) ? (value as string[]) : [];
            const on = list.includes(o);
            return (
              <button
                key={o}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(on ? list.filter((x) => x !== o) : [...list, o]);
                  onBlur();
                }}
                className={`tag ${on ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}

      {f.type === "boolean" && (
        <div className="flex items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            id={f.id}
            disabled={disabled}
            checked={value === true}
            onChange={(e) => {
              onChange(e.target.checked);
              onBlur();
            }}
            className="mt-0.5 accent-[#1d4e89]"
          />
          <span className="text-muted">Confirmed</span>
        </div>
      )}

      {f.help && <p className="help mt-1">{f.help}</p>}
    </>
  );
}
