"use client";

import { useMemo, useState, useTransition } from "react";
import {
  FIELD_TYPES,
  slug,
  uniqueId,
  type Column,
  type Field,
  type FieldType,
  type FormData,
  type FormSchema,
  type Section,
} from "@/lib/forms";
import { saveTemplate } from "@/app/actions";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";

const NEEDS_OPTIONS: FieldType[] = ["select", "multiselect"];

export function TemplateBuilder({
  templateKey,
  name: initialName,
  schema: initialSchema,
  inUse,
}: {
  templateKey: string;
  name: string;
  schema: FormSchema;
  inUse: number;
}) {
  const [schema, setSchema] = useState<FormSchema>(initialSchema);
  const [name, setName] = useState(initialName);
  const [activeId, setActiveId] = useState(initialSchema.sections[0]?.id ?? "");
  const [openField, setOpenField] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [whole, setWhole] = useState(false);
  const [previewData, setPreviewData] = useState<FormData>({});
  const [pending, start] = useTransition();

  const section = schema.sections.find((s) => s.id === activeId) ?? schema.sections[0];
  const allFields = useMemo(() => schema.sections.flatMap((s) => s.fields), [schema]);

  const edit = (fn: (draft: FormSchema) => FormSchema) => {
    setSchema((prev) => fn(structuredClone(prev)));
    setDirty(true);
  };

  const editSection = (fn: (s: Section) => void) =>
    edit((draft) => {
      const target = draft.sections.find((s) => s.id === section.id);
      if (target) fn(target);
      return draft;
    });

  const editField = (fieldId: string, fn: (f: Field) => void) =>
    edit((draft) => {
      for (const s of draft.sections) {
        const f = s.fields.find((x) => x.id === fieldId);
        if (f) fn(f);
      }
      return draft;
    });

  const move = <T,>(list: T[], from: number, to: number) => {
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  };

  const addSection = () =>
    edit((draft) => {
      const id = `section-${draft.sections.length + 1}`;
      draft.sections.push({ id, title: `Section ${draft.sections.length + 1}`, fields: [] });
      setActiveId(id);
      return draft;
    });

  const addField = (type: FieldType) =>
    edit((draft) => {
      const target = draft.sections.find((s) => s.id === section.id);
      if (!target) return draft;
      const label = type === "static" ? "Guidance" : "New question";
      const id = uniqueId(draft, slug(label));
      const field: Field = { id, label, type };
      if (NEEDS_OPTIONS.includes(type)) field.options = ["Yes", "No"];
      if (type === "table") field.columns = [{ id: "column-1", label: "Column 1", type: "text" }];
      if (type === "static") field.body = "Explain what the author needs to know here.";
      target.fields.push(field);
      setOpenField(id);
      return draft;
    });

  const save = () =>
    start(async () => {
      await saveTemplate(templateKey, schema, name);
      setDirty(false);
    });

  return (
    <div className="space-y-4">
      <div className="panel no-print">
        <div className="panel-head">
          <h1 className="eyebrow">Template builder</h1>
          <span className="stamp">
            {inUse} record{inUse === 1 ? "" : "s"} use this template
          </span>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_120px_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="template-name">
              Document name
            </label>
            <input
              id="template-name"
              className="input input-dense"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDirty(true);
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor="template-version">
              Version
            </label>
            <input
              id="template-version"
              className="input input-dense"
              value={schema.version}
              onChange={(e) => edit((d) => ({ ...d, version: e.target.value }))}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              className={`btn ${whole ? "btn-quiet" : ""}`}
              onClick={() => setWhole(false)}
            >
              Build
            </button>
            <button
              className={`btn ${whole ? "" : "btn-quiet"}`}
              onClick={() => setWhole(true)}
            >
              Whole document
            </button>
            {whole && <PrintButton />}
            <button className="btn" onClick={save} disabled={pending || !dirty}>
              {pending ? "Publishing…" : dirty ? "Publish changes" : "Published"}
            </button>
          </div>
        </div>
        {inUse > 0 && dirty && (
          <p className="border-t border-outline-variant bg-wash-amber px-4 py-2 text-sm text-pen-amber">
            {inUse} record{inUse === 1 ? "" : "s"} already use this template. Existing answers are
            kept; removing a question hides its answer rather than deleting it. Raise the version
            number so records show which wording they were completed under.
          </p>
        )}
      </div>

      {/* The whole document, top to bottom, as it prints. Kept mounted alongside
          the editor so switching back does not reset the preview. */}
      <div hidden={!whole}>
        <DocumentView
          schema={schema}
          data={previewData}
          showHidden
          header={{
            title: name,
            reference: `v${schema.version}`,
            client: "Template preview — not a client record",
            meta: `${schema.sections.length} section${schema.sections.length === 1 ? "" : "s"} · ${allFields.length} question${allFields.length === 1 ? "" : "s"}`,
          }}
        />
      </div>

      <div
        hidden={whole}
        className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]"
      >
        {/* Sections */}
        <aside className="panel self-start">
          <div className="panel-head">
            <span className="eyebrow">Sections</span>
          </div>
          <ul>
            {schema.sections.map((s, i) => (
              <li key={s.id} className="flex items-center border-b border-outline-variant last:border-b-0">
                <button
                  onClick={() => setActiveId(s.id)}
                  className={`min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${
                    section?.id === s.id ? "bg-wash-blue font-medium" : "hover:bg-primary/5"
                  }`}
                >
                  {s.title}
                  <span className="stamp ml-2">{s.fields.length}</span>
                </button>
                <span className="flex shrink-0 pr-1">
                  <button
                    className="stamp px-1 hover:text-ink"
                    aria-label={`Move ${s.title} up`}
                    onClick={() => edit((d) => ({ ...d, sections: move(d.sections, i, i - 1) }))}
                  >
                    ↑
                  </button>
                  <button
                    className="stamp px-1 hover:text-ink"
                    aria-label={`Move ${s.title} down`}
                    onClick={() => edit((d) => ({ ...d, sections: move(d.sections, i, i + 1) }))}
                  >
                    ↓
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <div className="bg-ground p-2">
            <button className="btn btn-quiet w-full justify-center" onClick={addSection}>
              Add section
            </button>
          </div>
        </aside>

        {/* Fields in the active section */}
        <section className="panel self-start">
          {section && (
            <>
              <div className="space-y-2 border-b border-outline-variant p-3">
                <div>
                  <label className="label" htmlFor="section-title">
                    Section title
                  </label>
                  <input
                    id="section-title"
                    className="input input-dense"
                    value={section.title}
                    onChange={(e) => editSection((s) => void (s.title = e.target.value))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="section-intro">
                    Guidance shown above this section
                  </label>
                  <input
                    id="section-intro"
                    className="input input-dense"
                    value={section.intro ?? ""}
                    onChange={(e) => editSection((s) => void (s.intro = e.target.value))}
                  />
                </div>
                {schema.sections.length > 1 && (
                  <button
                    className="btn btn-danger"
                    onClick={() =>
                      edit((d) => {
                        const next = d.sections.filter((s) => s.id !== section.id);
                        setActiveId(next[0]?.id ?? "");
                        return { ...d, sections: next };
                      })
                    }
                  >
                    Delete section
                  </button>
                )}
              </div>

              <ul className="divide-y divide-outline-variant">
                {section.fields.map((f, i) => (
                  <li key={f.id}>
                    <div className="flex items-center gap-2 px-3 py-2">
                      <button
                        className="min-w-0 flex-1 text-left"
                        onClick={() => setOpenField(openField === f.id ? null : f.id)}
                        aria-expanded={openField === f.id}
                      >
                        <span className="text-sm font-medium">{f.label}</span>
                        {f.required && <span className="ml-1 text-pen-red">*</span>}
                        <span className="stamp ml-2">{FIELD_TYPES[f.type]}</span>
                        {f.visibleWhen && <span className="stamp ml-2 text-pen-blue">conditional</span>}
                      </button>
                      <button
                        className="stamp px-1 hover:text-ink"
                        aria-label={`Move ${f.label} up`}
                        onClick={() => editSection((s) => void (s.fields = move(s.fields, i, i - 1)))}
                      >
                        ↑
                      </button>
                      <button
                        className="stamp px-1 hover:text-ink"
                        aria-label={`Move ${f.label} down`}
                        onClick={() => editSection((s) => void (s.fields = move(s.fields, i, i + 1)))}
                      >
                        ↓
                      </button>
                      <button
                        className="stamp px-1 hover:text-pen-red"
                        aria-label={`Delete ${f.label}`}
                        onClick={() =>
                          editSection((s) => void (s.fields = s.fields.filter((x) => x.id !== f.id)))
                        }
                      >
                        ✕
                      </button>
                    </div>

                    {openField === f.id && (
                      <FieldEditor
                        field={f}
                        allFields={allFields.filter((x) => x.id !== f.id)}
                        onChange={(fn) => editField(f.id, fn)}
                      />
                    )}
                  </li>
                ))}
                {section.fields.length === 0 && (
                  <li className="px-3 py-4 text-sm text-muted">
                    No questions in this section yet.
                  </li>
                )}
              </ul>

              <div className="flex flex-wrap gap-1.5 bg-ground p-3">
                {(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => (
                  <button key={t} className="tag bg-secondary-container text-on-secondary-container transition-colors duration-200 hover:bg-primary hover:text-on-primary" onClick={() => addField(t)}>
                    + {FIELD_TYPES[t]}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Live preview */}
        <section className="self-start">
          <div className="panel-head panel mb-3">
            <span className="eyebrow">Live preview</span>
            <span className="stamp">Fully interactive · nothing is saved</span>
          </div>
          <SchemaForm
            previewOnly
            cycleId=""
            templateKey={templateKey}
            schema={schema}
            initialData={{}}
            onDataChange={setPreviewData}
            canEdit
            submittedAt={null}
          />
        </section>
      </div>
    </div>
  );
}

function FieldEditor({
  field: f,
  allFields,
  onChange,
}: {
  field: Field;
  allFields: Field[];
  onChange: (fn: (f: Field) => void) => void;
}) {
  const conditionSource = allFields.find((x) => x.id === f.visibleWhen?.field);

  return (
    <div className="grid gap-3 bg-ground p-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`label-${f.id}`}>
          Question
        </label>
        <input
          id={`label-${f.id}`}
          className="input input-dense"
          value={f.label}
          onChange={(e) => onChange((x) => void (x.label = e.target.value))}
        />
      </div>

      <div>
        <label className="label" htmlFor={`type-${f.id}`}>
          Answer type
        </label>
        <select
          id={`type-${f.id}`}
          className="input input-dense"
          value={f.type}
          onChange={(e) =>
            onChange((x) => {
              x.type = e.target.value as FieldType;
              if (NEEDS_OPTIONS.includes(x.type) && !x.options) x.options = ["Yes", "No"];
              if (x.type === "table" && !x.columns)
                x.columns = [{ id: "column-1", label: "Column 1", type: "text" }];
            })
          }
        >
          {Object.entries(FIELD_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-end gap-4 pb-2">
        {f.type !== "static" && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.required}
              onChange={(e) => onChange((x) => void (x.required = e.target.checked))}
              className="accent-primary"
            />
            Required
          </label>
        )}
      </div>

      {f.type === "static" ? (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`body-${f.id}`}>
            Guidance text
          </label>
          <textarea
            id={`body-${f.id}`}
            className="input input-dense"
            value={f.body ?? ""}
            onChange={(e) => onChange((x) => void (x.body = e.target.value))}
          />
        </div>
      ) : (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`help-${f.id}`}>
            Help text under the answer
          </label>
          <input
            id={`help-${f.id}`}
            className="input input-dense"
            value={f.help ?? ""}
            onChange={(e) => onChange((x) => void (x.help = e.target.value))}
          />
        </div>
      )}

      {NEEDS_OPTIONS.includes(f.type) && (
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`options-${f.id}`}>
            Choices, one per line
          </label>
          <textarea
            id={`options-${f.id}`}
            className="input input-dense"
            value={(f.options ?? []).join("\n")}
            onChange={(e) =>
              onChange((x) => void (x.options = e.target.value.split("\n").filter(Boolean)))
            }
          />
        </div>
      )}

      {f.type === "table" && (
        <ColumnEditor columns={f.columns ?? []} onChange={(cols) => onChange((x) => void (x.columns = cols))} />
      )}

      <div className="sm:col-span-2 border-t border-outline-variant pt-3">
        <label className="label" htmlFor={`cond-${f.id}`}>
          Only show this when
        </label>
        <div className="flex flex-wrap gap-2">
          <select
            id={`cond-${f.id}`}
            className="input w-auto flex-1"
            value={f.visibleWhen?.field ?? ""}
            onChange={(e) =>
              onChange((x) => {
                x.visibleWhen = e.target.value
                  ? { field: e.target.value, in: x.visibleWhen?.in ?? [] }
                  : undefined;
              })
            }
          >
            <option value="">Always show</option>
            {allFields.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>

          {f.visibleWhen && (
            <input
              className="input w-auto flex-1"
              placeholder="equals… (comma separated)"
              aria-label="Values that reveal this question"
              value={(f.visibleWhen.in ?? []).join(", ")}
              onChange={(e) =>
                onChange((x) => {
                  if (x.visibleWhen)
                    x.visibleWhen.in = e.target.value.split(",").map((v) => v.trim()).filter(Boolean);
                })
              }
            />
          )}
        </div>
        {conditionSource?.options && (
          <p className="help mt-1">
            {conditionSource.label} offers: {conditionSource.options.join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}

function ColumnEditor({
  columns,
  onChange,
}: {
  columns: Column[];
  onChange: (cols: Column[]) => void;
}) {
  return (
    <div className="sm:col-span-2">
      <div className="eyebrow mb-1.5">Table columns</div>
      <ul className="space-y-1.5">
        {columns.map((c, i) => (
          <li key={i} className="flex gap-2">
            <input
              className="input flex-1"
              value={c.label}
              aria-label={`Column ${i + 1} heading`}
              onChange={(e) =>
                onChange(
                  columns.map((x, j) =>
                    j === i ? { ...x, label: e.target.value, id: slug(e.target.value) } : x,
                  ),
                )
              }
            />
            <select
              className="input w-32"
              value={c.type}
              aria-label={`Column ${i + 1} type`}
              onChange={(e) =>
                onChange(columns.map((x, j) => (j === i ? { ...x, type: e.target.value as Column["type"] } : x)))
              }
            >
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="date">Date</option>
            </select>
            <button
              className="stamp px-1 hover:text-pen-red"
              aria-label={`Remove column ${c.label}`}
              onClick={() => onChange(columns.filter((_, j) => j !== i))}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <button
        className="btn btn-quiet mt-2"
        onClick={() =>
          onChange([
            ...columns,
            { id: `column-${columns.length + 1}`, label: `Column ${columns.length + 1}`, type: "text" },
          ])
        }
      >
        Add column
      </button>
    </div>
  );
}
