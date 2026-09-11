"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Copy, LinkSimple } from "@/components/icons";
import {
  FIELD_TYPES,
  bumpVersion,
  hasErrors,
  lintSchema,
  slug,
  uniqueId,
  type Column,
  type Field,
  type FieldType,
  type FormData,
  type FormSchema,
  type LintIssue,
  type Section,
} from "@/lib/forms";
import { KNOWN_FIELDS } from "@/lib/bridge";
import { saveTemplate } from "@/app/actions";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { useToast } from "@/components/Toast";
import { Callout } from "@/components/ui";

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
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { confirm } = useToast();

  const section = schema.sections.find((s) => s.id === activeId) ?? schema.sections[0];
  const allFields = useMemo(() => schema.sections.flatMap((s) => s.fields), [schema]);
  const issues = useMemo(() => lintSchema(schema), [schema]);
  const blocked = hasErrors(issues);
  const issuesFor = (fieldId: string) => issues.filter((i) => i.fieldId === fieldId);
  const sectionIssueCount = (sectionId: string) =>
    issues.filter((i) => i.sectionId === sectionId && i.level === "error").length;

  // Leaving with unpublished changes loses them; the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const edit = (fn: (draft: FormSchema) => FormSchema) => {
    setSchema((prev) => fn(structuredClone(prev)));
    setDirty(true);
    setNotice(null);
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
      const id = uniqueSectionId(draft, `section-${draft.sections.length + 1}`);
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

  const duplicateField = (f: Field, at: number) =>
    edit((draft) => {
      const target = draft.sections.find((s) => s.id === section.id);
      if (!target) return draft;
      const copy = structuredClone(f);
      copy.id = uniqueId(draft, f.id);
      copy.label = `${f.label} (copy)`;
      target.fields.splice(at + 1, 0, copy);
      setOpenField(copy.id);
      return draft;
    });

  const moveFieldTo = (fieldId: string, sectionId: string) =>
    edit((draft) => {
      const from = draft.sections.find((s) => s.fields.some((f) => f.id === fieldId));
      const to = draft.sections.find((s) => s.id === sectionId);
      if (!from || !to || from === to) return draft;
      const [f] = from.fields.splice(from.fields.findIndex((x) => x.id === fieldId), 1);
      to.fields.push(f);
      return draft;
    });

  const save = () =>
    start(async () => {
      // A template already in use must say which wording a record was completed
      // under, so a republish that forgot to raise the version gets one raised.
      const next =
        inUse > 0 && schema.version === initialSchema.version
          ? { ...schema, version: bumpVersion(schema.version) }
          : schema;
      const result = await saveTemplate(templateKey, next, name);
      if (result && "error" in result) {
        setNotice(result.error ?? "Publishing was refused.");
        return;
      }
      setSchema(next);
      setDirty(false);
      setNotice(
        next.version !== schema.version
          ? `Published as v${next.version} — the version was raised because ${inUse} record${inUse === 1 ? "" : "s"} already use this template.`
          : `Published as v${next.version}.`,
      );
    });

  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");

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
            <button className={`btn ${whole ? "btn-quiet" : ""}`} aria-pressed={!whole} onClick={() => setWhole(false)}>
              Build
            </button>
            <button className={`btn ${whole ? "" : "btn-quiet"}`} aria-pressed={whole} onClick={() => setWhole(true)}>
              Whole document
            </button>
            {whole && <PrintButton />}
            <button
              className="btn"
              onClick={save}
              disabled={pending || !dirty || blocked}
              title={blocked ? "Fix the errors listed below before publishing." : undefined}
            >
              {pending ? "Publishing…" : dirty ? "Publish changes" : "Published"}
            </button>
          </div>
        </div>

        {(errors.length > 0 || warnings.length > 0) && (
          <div className="border-t border-outline-variant px-4 py-3">
            <Callout tone={errors.length > 0 ? "danger" : "warn"} title={errors.length > 0 ? `${errors.length} problem${errors.length === 1 ? "" : "s"} stop this template publishing` : `${warnings.length} thing${warnings.length === 1 ? "" : "s"} to check`}>
              <ul className="space-y-0.5">
                {[...errors, ...warnings].slice(0, 6).map((i, n) => (
                  <li key={n}>
                    <button
                      type="button"
                      className="text-left underline-offset-2 hover:underline"
                      onClick={() => {
                        setWhole(false);
                        if (i.sectionId) setActiveId(i.sectionId);
                        if (i.fieldId) setOpenField(i.fieldId);
                      }}
                    >
                      {i.message}
                    </button>
                  </li>
                ))}
                {issues.length > 6 && <li className="text-xs opacity-80">…and {issues.length - 6} more.</li>}
              </ul>
            </Callout>
          </div>
        )}

        {notice && (
          <p className="border-t border-outline-variant px-4 py-2 text-sm text-pen-green">{notice}</p>
        )}
        {inUse > 0 && dirty && (
          <p className="border-t border-outline-variant bg-wash-amber px-4 py-2 text-sm text-pen-amber">
            {inUse} record{inUse === 1 ? "" : "s"} already use this template. Submitted documents keep
            the wording they were signed under; drafts follow the new wording, and a removed question
            hides its answer rather than deleting it. The version is raised on publish unless you set
            it yourself.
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
            {schema.sections.map((s, i) => {
              const bad = sectionIssueCount(s.id);
              return (
                <li key={s.id} className="flex items-center border-b border-outline-variant last:border-b-0">
                  <button
                    onClick={() => setActiveId(s.id)}
                    className={`min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${
                      section?.id === s.id ? "bg-wash-blue font-medium" : "hover:bg-primary/5"
                    }`}
                  >
                    {s.title || <span className="text-faint">Untitled</span>}
                    <span className="stamp ml-2">{s.fields.length}</span>
                    {bad > 0 && <span className="stamp ml-1 text-pen-red">{bad} !</span>}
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
              );
            })}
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
                    onClick={async () => {
                      if (
                        !(await confirm(`Delete “${section.title}” and its ${section.fields.length} question(s)?`, {
                          tone: "danger",
                          confirmLabel: "Delete",
                        }))
                      )
                        return;
                      edit((d) => {
                        const next = d.sections.filter((s) => s.id !== section.id);
                        setActiveId(next[0]?.id ?? "");
                        return { ...d, sections: next };
                      });
                    }}
                  >
                    Delete section
                  </button>
                )}
              </div>

              <ul className="divide-y divide-outline-variant">
                {section.fields.map((f, i) => {
                  const bad = issuesFor(f.id);
                  const linked = KNOWN_FIELDS[f.id];
                  return (
                    <li key={f.id}>
                      <div className="flex items-center gap-1.5 px-3 py-2">
                        <button
                          className="min-w-0 flex-1 text-left"
                          onClick={() => setOpenField(openField === f.id ? null : f.id)}
                          aria-expanded={openField === f.id}
                        >
                          <span className="text-sm font-medium">
                            {f.label || <span className="text-faint">Unworded question</span>}
                          </span>
                          {f.required && <span className="ml-1 text-pen-red">*</span>}
                          <span className="stamp ml-2">{FIELD_TYPES[f.type]}</span>
                          {f.visibleWhen && <span className="stamp ml-2 text-pen-blue">conditional</span>}
                          {linked && (
                            <span className="stamp ml-2 inline-flex items-center gap-1 text-pen-green" title={linked}>
                              <LinkSimple size={10} aria-hidden /> linked
                            </span>
                          )}
                          {bad.length > 0 && (
                            <span className={`stamp ml-2 ${bad.some((b) => b.level === "error") ? "text-pen-red" : "text-pen-amber"}`}>
                              {bad.length} to fix
                            </span>
                          )}
                        </button>
                        <button
                          className="stamp px-1 hover:text-ink"
                          aria-label={`Duplicate ${f.label}`}
                          title="Duplicate"
                          onClick={() => duplicateField(f, i)}
                        >
                          <Copy size={12} aria-hidden />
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
                          onClick={async () => {
                            const dependants = allFields.filter((x) => x.visibleWhen?.field === f.id);
                            const message = [
                              linked ? `“${f.label}” is linked to the CRM (${linked}). Deleting it breaks that link.` : "",
                              dependants.length
                                ? `${dependants.length} question(s) are revealed by it and will never show again.`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" ");
                            if (
                              !(await confirm(message ? `${message} Delete anyway?` : `Delete “${f.label}”?`, {
                                tone: "danger",
                                confirmLabel: "Delete",
                              }))
                            )
                              return;
                            editSection((s) => void (s.fields = s.fields.filter((x) => x.id !== f.id)));
                          }}
                        >
                          ✕
                        </button>
                      </div>

                      {openField === f.id && (
                        <FieldEditor
                          field={f}
                          allFields={allFields.filter((x) => x.id !== f.id)}
                          sections={schema.sections}
                          currentSectionId={section.id}
                          issues={bad}
                          linked={linked}
                          onChange={(fn) => editField(f.id, fn)}
                          onMove={(sectionId) => moveFieldTo(f.id, sectionId)}
                        />
                      )}
                    </li>
                  );
                })}
                {section.fields.length === 0 && (
                  <li className="px-3 py-4 text-sm text-muted">
                    No questions in this section yet.
                  </li>
                )}
              </ul>

              <div className="flex flex-wrap gap-1.5 bg-ground p-3">
                {(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => (
                  <button
                    key={t}
                    className="tag bg-secondary-container text-on-secondary-container transition-colors duration-200 hover:bg-primary hover:text-on-primary"
                    onClick={() => addField(t)}
                  >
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

function uniqueSectionId(schema: FormSchema, base: string) {
  const taken = new Set(schema.sections.map((s) => s.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function FieldEditor({
  field: f,
  allFields,
  sections,
  currentSectionId,
  issues,
  linked,
  onChange,
  onMove,
}: {
  field: Field;
  allFields: Field[];
  sections: Section[];
  currentSectionId: string;
  issues: LintIssue[];
  linked?: string;
  onChange: (fn: (f: Field) => void) => void;
  onMove: (sectionId: string) => void;
}) {
  const conditionSource = allFields.find((x) => x.id === f.visibleWhen?.field);
  const chosen = (f.visibleWhen?.in ?? []).map(String);

  const toggleValue = (v: string) =>
    onChange((x) => {
      if (!x.visibleWhen) return;
      const have = x.visibleWhen.in.map(String);
      x.visibleWhen.in = have.includes(v) ? have.filter((y) => y !== v) : [...have, v];
    });

  return (
    <div className="grid gap-3 bg-ground p-3 sm:grid-cols-2">
      {issues.length > 0 && (
        <ul className="sm:col-span-2 space-y-0.5 text-xs">
          {issues.map((i, n) => (
            <li key={n} className={i.level === "error" ? "text-pen-red" : "text-pen-amber"}>
              {i.message}
            </li>
          ))}
        </ul>
      )}
      {linked && (
        <p className="sm:col-span-2 flex items-start gap-1.5 text-xs text-pen-green">
          <LinkSimple size={12} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            <span className="font-medium">Linked to the CRM.</span> {linked}. The link rides on the
            question id <code className="font-mono">{f.id}</code>; the wording can change freely.
          </span>
        </p>
      )}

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
              if (x.type === "static") x.required = undefined;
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

      <div className="flex flex-wrap items-end gap-4 pb-2">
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
        {f.type === "number" && (
          <div>
            <label className="label" htmlFor={`unit-${f.id}`}>
              Unit
            </label>
            <input
              id={`unit-${f.id}`}
              className="input input-dense w-28"
              placeholder="e.g. people"
              value={f.unit ?? ""}
              onChange={(e) => onChange((x) => void (x.unit = e.target.value || undefined))}
            />
          </div>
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
            {allFields
              .filter((x) => x.type !== "static" && x.type !== "table" && x.type !== "richtext")
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
          </select>

          {f.visibleWhen && conditionSource?.type === "boolean" && (
            <span className="stamp self-center">is confirmed</span>
          )}
          {f.visibleWhen && conditionSource?.options && (
            <div className="flex w-full flex-wrap gap-1.5">
              {conditionSource.options.map((o) => {
                const on = chosen.includes(o);
                return (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleValue(o)}
                    className={`tag ${on ? "bg-primary text-on-primary" : "text-on-surface-variant hover:bg-primary/10"}`}
                  >
                    {o}
                  </button>
                );
              })}
            </div>
          )}
          {f.visibleWhen && !conditionSource?.options && conditionSource?.type !== "boolean" && (
            <input
              className="input w-auto flex-1"
              placeholder="equals… (comma separated)"
              aria-label="Values that reveal this question"
              value={chosen.join(", ")}
              onChange={(e) =>
                onChange((x) => {
                  if (x.visibleWhen)
                    x.visibleWhen.in = e.target.value.split(",").map((v) => v.trim()).filter(Boolean);
                })
              }
            />
          )}
        </div>
        {f.visibleWhen && conditionSource?.type === "boolean" && chosen.length === 0 && (
          <button type="button" className="stamp mt-1 underline" onClick={() => toggleValue("true")}>
            Set to “when confirmed”
          </button>
        )}
      </div>

      {sections.length > 1 && (
        <div className="sm:col-span-2 border-t border-outline-variant pt-3">
          <label className="label" htmlFor={`move-${f.id}`}>
            Move to section
          </label>
          <select
            id={`move-${f.id}`}
            className="input input-dense w-auto"
            value={currentSectionId}
            onChange={(e) => onMove(e.target.value)}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title || "Untitled"}
              </option>
            ))}
          </select>
        </div>
      )}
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
