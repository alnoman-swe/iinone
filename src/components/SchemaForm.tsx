"use client";

import { useMemo, useState, useTransition } from "react";
import {
  completeness,
  missingFields,
  sectionProgress,
  visible,
  type Column,
  type Field,
  type FormData as Data,
  type FormSchema,
} from "@/lib/forms";
import { reopenForm, saveForm, submitForm } from "@/app/actions";
import { Prose } from "@/components/Prose";

export function SchemaForm({
  cycleId,
  templateKey,
  schema,
  initialData,
  canEdit,
  submittedAt,
  submitLabel = "Submit",
  previewOnly = false,
  onDataChange,
}: {
  cycleId: string;
  templateKey: string;
  schema: FormSchema;
  initialData: Data;
  canEdit: boolean;
  submittedAt: string | null;
  submitLabel?: string;
  /** Builder preview: fully interactive, but nothing is written back. */
  previewOnly?: boolean;
  /** Lets the builder render the same answers as a whole document. */
  onDataChange?: (data: Data) => void;
}) {
  const [data, setData] = useState<Data>(initialData);
  const [active, setActive] = useState(schema.sections[0]?.id ?? "");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const progress = useMemo(() => sectionProgress(schema, data), [schema, data]);
  const percent = useMemo(() => completeness(schema, data), [schema, data]);
  const missing = useMemo(() => missingFields(schema, data), [schema, data]);
  const section = schema.sections.find((s) => s.id === active) ?? schema.sections[0];

  const set = (id: string, value: unknown) => {
    const next = { ...data, [id]: value };
    setData(next);
    onDataChange?.(next);
    setDirty(true);
  };

  const persist = () => {
    if (!dirty || !canEdit || previewOnly) return;
    start(async () => {
      await saveForm(cycleId, templateKey, data);
      setDirty(false);
    });
  };

  const submit = () =>
    start(async () => {
      await saveForm(cycleId, templateKey, data);
      const result = await submitForm(cycleId, templateKey);
      setError(result && "error" in result ? (result.error ?? null) : null);
    });

  if (!section) return <p className="help p-4">This template has no sections yet.</p>;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="panel">
          <div className="panel-head">
            <span className="eyebrow">Sections</span>
            <span className="num text-sm">{percent}%</span>
          </div>
          <div className="h-1 bg-ground">
            <div
              className="h-full bg-pen-blue transition-[width] duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
          <nav>
            {progress.map((p) => (
              <button
                key={p.id}
                onClick={() => setActive(p.id)}
                className={`flex w-full items-baseline justify-between gap-2 border-b border-outline-variant px-3 py-2 text-left text-sm last:border-b-0 ${
                  section.id === p.id ? "bg-wash-blue font-medium" : "hover:bg-primary/5"
                }`}
              >
                <span className="min-w-0 truncate">{p.title}</span>
                <span className={`num text-xs ${p.complete ? "text-pen-green" : "text-muted"}`}>
                  {p.done}/{p.total}
                </span>
              </button>
            ))}
          </nav>
        </div>

        {canEdit && !previewOnly && (
          <div className="mt-3 space-y-2">
            <button
              className="btn w-full justify-center"
              onClick={submit}
              disabled={pending || missing.length > 0}
            >
              {pending ? "Working…" : submitLabel}
            </button>
            {missing.length > 0 && (
              <p className="help">
                {missing.length} required answer{missing.length === 1 ? "" : "s"} still needed.
              </p>
            )}
            {error && <p className="text-xs text-pen-red">{error}</p>}
          </div>
        )}

        {submittedAt && !previewOnly && (
          <form action={reopenForm.bind(null, cycleId, templateKey)} className="mt-3">
            <p className="stamp">Submitted {new Date(submittedAt).toLocaleDateString("en-GB")}</p>
            <button className="btn btn-quiet mt-2 w-full justify-center" type="submit">
              Reopen for editing
            </button>
          </form>
        )}
      </aside>

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-base font-medium">{section.title}</h2>
          <span className="stamp">
            {dirty ? "Unsaved" : pending ? "Saving" : "Saved"} · v{schema.version}
          </span>
        </div>
        {section.intro && (
          <p className="bg-ground px-6 py-3.5 text-sm text-muted">
            {section.intro}
          </p>
        )}

        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {section.fields
            .filter((f) => visible(f, data))
            .map((f) => (
              <div
                key={f.id}
                className={
                  ["textarea", "multiselect", "richtext", "table", "static"].includes(f.type)
                    ? "sm:col-span-2"
                    : ""
                }
              >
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

  if (f.type === "static") {
    return (
      <div className="border-l-2 border-pen-blue bg-wash-blue px-3 py-2.5">
        <div className="eyebrow mb-1">{f.label}</div>
        <p className="text-sm leading-relaxed text-muted">{f.body}</p>
      </div>
    );
  }

  return (
    <>
      <label className="label" htmlFor={f.id}>
        {f.label}
        {f.required && <span className="ml-1 text-pen-red">*</span>}
        {f.unit && <span className="ml-1 font-normal text-faint">({f.unit})</span>}
      </label>

      {f.type === "richtext" && (
        <RichText id={f.id} value={String(value ?? "")} disabled={disabled} onChange={onChange} onBlur={onBlur} />
      )}

      {f.type === "table" && (
        <TableField
          columns={f.columns ?? []}
          rows={Array.isArray(value) ? (value as Record<string, unknown>[]) : []}
          disabled={disabled}
          onChange={onChange}
          onBlur={onBlur}
        />
      )}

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
                className={`tag ${on ? "bg-primary text-on-primary" : "text-on-surface-variant hover:bg-primary/10"}`}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}

      {f.type === "boolean" && (
        <div className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            id={f.id}
            disabled={disabled}
            checked={value === true}
            onChange={(e) => {
              onChange(e.target.checked);
              onBlur();
            }}
            className="mt-0.5 accent-primary"
          />
          <span className="text-muted">Confirmed</span>
        </div>
      )}

      {f.help && <p className="help mt-1">{f.help}</p>}
    </>
  );
}

/** Long prose with a live preview, so authors see the document as they write. */
function RichText({
  id,
  value,
  disabled,
  onChange,
  onBlur,
}: {
  id: string;
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const [preview, setPreview] = useState(false);

  return (
    <div className="overflow-hidden rounded-2xl bg-surface-container-low">
      <div className="flex items-center justify-between bg-ground px-2 py-1">
        <span className="stamp">**bold** · *italic* · # heading · - bullet</span>
        <button
          type="button"
          className={`stamp px-1.5 py-0.5 ${preview ? "bg-primary text-on-primary" : "hover:bg-primary/10"}`}
          onClick={() => setPreview(!preview)}
        >
          {preview ? "Write" : "Preview"}
        </button>
      </div>

      {preview ? (
        <div className="px-3 py-2">
          <Prose text={value} />
        </div>
      ) : (
        <textarea
          id={id}
          disabled={disabled}
          value={value}
          onBlur={onBlur}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-h-[180px] resize-y bg-paper px-3 py-2 text-sm leading-relaxed focus:bg-surface focus:outline-none"
        />
      )}
    </div>
  );
}

function TableField({
  columns,
  rows,
  disabled,
  onChange,
  onBlur,
}: {
  columns: Column[];
  rows: Record<string, unknown>[];
  disabled: boolean;
  onChange: (v: unknown) => void;
  onBlur: () => void;
}) {
  const update = (i: number, colId: string, v: unknown) => {
    const next = rows.map((r, j) => (j === i ? { ...r, [colId]: v } : r));
    onChange(next);
  };

  if (columns.length === 0) {
    return <p className="help">No columns defined. Add them in the template builder.</p>;
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-surface-container-low">
      <div className="overflow-x-auto">
        <table className="data">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.id}>{c.label}</th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c.id} className="p-0">
                    <input
                      type={c.type === "number" ? "number" : c.type === "date" ? "date" : "text"}
                      disabled={disabled}
                      value={String(row[c.id] ?? "")}
                      aria-label={c.label}
                      onBlur={onBlur}
                      onChange={(e) =>
                        update(i, c.id, c.type === "number" ? Number(e.target.value) : e.target.value)
                      }
                      className="w-full bg-transparent px-3 py-1.5 text-sm focus:bg-wash-blue focus:outline-none"
                    />
                  </td>
                ))}
                <td className="p-0 text-center">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      onChange(rows.filter((_, j) => j !== i));
                      onBlur();
                    }}
                    className="stamp px-2 py-1.5 hover:text-pen-red"
                    aria-label={`Remove row ${i + 1}`}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-3 text-sm text-muted">
                  No rows yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="bg-ground p-2">
        <button
          type="button"
          className="btn btn-quiet"
          disabled={disabled}
          onClick={() => onChange([...rows, Object.fromEntries(columns.map((c) => [c.id, ""]))])}
        >
          Add row
        </button>
      </div>
    </div>
  );
}
