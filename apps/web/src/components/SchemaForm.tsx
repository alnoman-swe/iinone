"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CaretLeft, CaretRight } from "@/components/icons";
import {
  completeness,
  missingFields,
  sectionProgress,
  visible,
  type Column,
  type Field,
  type FormData as Data,
  type FormSchema,
} from "@iinone/core/forms";
import { reopenForm, saveForm, submitForm } from "@/app/actions";
import { Prose } from "@/components/Prose";
import { Req } from "@/components/ui";
import { ActionForm, FAILED, Submit } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";

// A thrown action is a network or server failure; a refusal comes back as `{ error }`.
const failure = (e: unknown) => (console.error(e), FAILED);

export function SchemaForm({
  cycleId,
  templateKey,
  scope = "",
  schema,
  initialData,
  canEdit,
  submittedAt,
  submitLabel = "Submit",
  previewOnly = false,
  onDataChange,
  activeSection,
  onSectionChange,
  focusField,
}: {
  cycleId: string;
  templateKey: string;
  /** "" for a cycle document; an audit visit id for a per-visit one. */
  scope?: string;
  schema: FormSchema;
  initialData: Data;
  canEdit: boolean;
  /** Formatted on the server in the reader's zone (fmtDateIn), so server and browser render the same text. */
  submittedAt: string | null;
  submitLabel?: string;
  /** Builder preview: fully interactive, but nothing is written back. */
  previewOnly?: boolean;
  /** Lets the builder render the same answers as a whole document. */
  onDataChange?: (data: Data) => void;
  /** Builder: the section being edited, so the preview shows the same one. */
  activeSection?: string;
  onSectionChange?: (id: string) => void;
  /** Builder: the question being edited, outlined and scrolled into view. */
  focusField?: string | null;
}) {
  const [data, setData] = useState<Data>(initialData);
  const [ownActive, setOwnActive] = useState(schema.sections[0]?.id ?? "");
  const active = activeSection ?? ownActive;
  const setActive = onSectionChange ?? setOwnActive;
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { notify } = useToast();
  // The answer to jump to once its section has rendered. A ref, not state: it
  // is consumed by the effect below and must not itself cause a render.
  const focusId = useRef<string | null>(null);

  const progress = useMemo(() => sectionProgress(schema, data), [schema, data]);
  const percent = useMemo(() => completeness(schema, data), [schema, data]);
  const missing = useMemo(() => missingFields(schema, data), [schema, data]);
  const index = Math.max(0, schema.sections.findIndex((s) => s.id === active));
  const section = schema.sections[index];

  // Jumping to a missing answer: switch section, then focus once it has rendered.
  useEffect(() => {
    const id = focusId.current;
    if (!id) return;
    focusId.current = null;
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "center" });
    (el as HTMLElement | null)?.focus?.();
  }, [active]);

  // The builder opened a question: bring its preview into view.
  useEffect(() => {
    if (!focusField) return;
    document.getElementById(`wrap-${focusField}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focusField, active]);

  const set = (id: string, value: unknown) => {
    const next = { ...data, [id]: value };
    setData(next);
    onDataChange?.(next);
    setDirty(true);
  };

  const persist = () => {
    if (!dirty || !canEdit || previewOnly) return;
    start(async () => {
      try {
        const refused = await saveForm(cycleId, templateKey, data, scope);
        if (refused) return setError(refused.error);
        setDirty(false);
        setError(null);
      } catch (e) {
        setError(failure(e));
      }
    });
  };

  const submit = () =>
    start(async () => {
      try {
        const refused = await saveForm(cycleId, templateKey, data, scope);
        if (refused) return setError(refused.error);
        setDirty(false);
        const result = await submitForm(cycleId, templateKey, scope);
        setError(result.error ?? null);
        if (!result.error) notify("Submitted");
      } catch (e) {
        setError(failure(e));
      }
    });

  const jumpTo = (f: Field) => {
    const home = schema.sections.find((s) => s.fields.some((x) => x.id === f.id));
    focusId.current = f.id;
    if (home && home.id !== active) setActive(home.id);
    else {
      // Already on the right section: nothing will re-render, so focus now.
      focusId.current = null;
      const el = document.getElementById(f.id);
      el?.scrollIntoView({ block: "center" });
      (el as HTMLElement | null)?.focus?.();
    }
  };

  if (!section) return <p className="help p-4">This template has no sections yet.</p>;

  const readOnly = !canEdit;

  return (
    <div className={previewOnly ? "grid gap-4" : "grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"}>
      {/* On a phone the questions come first and the section list, with the
          Submit button, follows them — the action sits after the work. */}
      <aside className="order-last lg:order-0 lg:sticky lg:top-4 lg:self-start" hidden={previewOnly}>
        <div className="panel">
          <div className="panel-head">
            <span className="eyebrow">Sections</span>
            <span className="num text-sm">{percent}% complete</span>
          </div>
          <div
            role="progressbar"
            aria-label="Answers completed"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1 bg-ground"
          >
            <div
              className="h-full bg-pen-blue transition-[width] duration-200"
              style={{ width: `${percent}%` }}
            />
          </div>
          <nav aria-label="Form sections">
            {progress.map((p, i) => (
              <button
                key={p.id}
                onClick={() => setActive(p.id)}
                aria-current={section.id === p.id ? "true" : undefined}
                className={`flex w-full items-baseline justify-between gap-2 border-b border-outline-variant px-3 py-2 text-left text-sm last:border-b-0 ${
                  section.id === p.id ? "bg-wash-blue font-medium" : "hover:bg-primary/5"
                }`}
              >
                <span className="min-w-0 truncate">
                  <span className="num mr-1.5 text-xs text-faint">{i + 1}</span>
                  {p.title}
                </span>
                <span className={`num text-xs ${p.complete ? "text-pen-green" : "text-muted"}`}>
                  {p.total === 0 ? "—" : `${p.done}/${p.total}`}
                  <span className="sr-only"> answered</span>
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
              aria-describedby={missing.length > 0 ? "missing-answers" : undefined}
            >
              {pending ? "Working…" : submitLabel}
            </button>
            {missing.length > 0 && (
              <details className="panel text-sm">
                <summary id="missing-answers" className="cursor-pointer px-3 py-2 text-xs text-muted">
                  {missing.length} required answer{missing.length === 1 ? "" : "s"} still needed before
                  you can submit
                </summary>
                <ul className="max-h-64 overflow-y-auto border-t border-outline-variant">
                  {missing.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => jumpTo(f)}
                        className="w-full truncate px-3 py-1.5 text-left text-xs hover:bg-primary/5"
                      >
                        {f.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs text-pen-red">
            {error}
          </p>
        )}

        {submittedAt && !previewOnly && (
          <ActionForm action={reopenForm.bind(null, cycleId, templateKey, scope)} success="Reopened for editing" className="mt-3">
            <p className="stamp">Submitted {submittedAt}</p>
            <Submit className="btn btn-quiet mt-2 w-full justify-center" busyText="Reopening…">
              Reopen for editing
            </Submit>
          </ActionForm>
        )}
      </aside>

      <section className="panel">
        <div className="panel-head">
          <h2 className="text-base font-medium">{section.title}</h2>
          <span className="stamp" role="status">
            {readOnly
              ? "Read only"
              : dirty
                ? "Unsaved"
                : pending
                  ? "Saving"
                  : "Saved"}{" "}
            · v{schema.version}
            {previewOnly && ` · ${percent}% complete`}
          </span>
        </div>
        {section.intro && (
          <p className="bg-ground px-6 py-3.5 text-sm text-muted">
            {section.intro}
          </p>
        )}

        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {section.fields.map((f) => {
            const shown = visible(f, data);
            const focused = f.id === focusField;
            // A question hidden by its reveal rule leaves no trace for the
            // reader, but the author editing it needs to see where it would go.
            if (!shown && !focused) return null;
            const wide = ["textarea", "multiselect", "richtext", "table", "static"].includes(f.type);
            return (
              <div
                key={f.id}
                id={`wrap-${f.id}`}
                className={`${wide ? "sm:col-span-2" : ""} ${
                  focused ? "-m-2 rounded-lg p-2 ring-2 ring-primary/40 transition-shadow" : ""
                }`}
              >
                {shown ? (
                  <FieldInput
                    field={f}
                    value={data[f.id]}
                    disabled={readOnly}
                    onChange={(v) => set(f.id, v)}
                    onBlur={persist}
                  />
                ) : (
                  <p className="help border-l-2 border-dashed border-outline-variant pl-3">
                    <span className="font-medium text-ink">{f.label || "This question"}</span> is hidden until “
                    {schema.sections.flatMap((s) => s.fields).find((x) => x.id === f.visibleWhen?.field)?.label ??
                      f.visibleWhen?.field}
                    ” is {f.visibleWhen?.in.map(String).join(" or ") || "answered"}.
                  </p>
                )}
              </div>
            );
          })}
          {section.fields.filter((f) => visible(f, data)).length === 0 && (
            <p className="help sm:col-span-2">Nothing to answer in this section for the choices made so far.</p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-outline-variant bg-ground px-4 py-2.5">
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={index === 0}
            onClick={() => setActive(schema.sections[index - 1].id)}
          >
            <CaretLeft size={14} aria-hidden /> Previous
          </button>
          <span className="num text-xs text-muted">
            {index + 1} / {schema.sections.length}
          </span>
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            disabled={index >= schema.sections.length - 1}
            onClick={() => setActive(schema.sections[index + 1].id)}
          >
            Next <CaretRight size={14} aria-hidden />
          </button>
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
        {f.required && <Req />}
        {f.unit && <span className="ml-1 font-normal text-faint">({f.unit})</span>}
      </label>

      {f.type === "richtext" && (
        <RichText id={f.id} value={String(value ?? "")} disabled={disabled} onChange={onChange} onBlur={onBlur} />
      )}

      {f.type === "table" && (
        <TableField
          id={f.id}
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
        <div id={f.id} role="group" aria-label={f.label} tabIndex={-1} className="flex flex-wrap gap-1.5">
          {f.options?.map((o) => {
            const list = Array.isArray(value) ? (value as string[]) : [];
            const on = list.includes(o);
            return (
              <button
                key={o}
                type="button"
                disabled={disabled}
                aria-pressed={on}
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
  id,
  columns,
  rows,
  disabled,
  onChange,
  onBlur,
}: {
  id: string;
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
    <div id={id} className="overflow-hidden rounded-2xl bg-surface-container-low">
      <div className="overflow-x-auto">
        <table className="data">
          <thead>
            <tr>
              {columns.map((c) => (
                <th scope="col" key={c.id}>{c.label}</th>
              ))}
              <th scope="col" className="w-8">
                <span className="sr-only">Actions</span>
              </th>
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
                        update(
                          i,
                          c.id,
                          c.type === "number"
                            ? e.target.value === ""
                              ? ""
                              : Number(e.target.value)
                            : e.target.value,
                        )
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
