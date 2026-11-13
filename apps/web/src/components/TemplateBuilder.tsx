"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  attachClosestEdge,
  extractClosestEdge,
  type Edge,
} from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import { getReorderDestinationIndex } from "@atlaskit/pragmatic-drag-and-drop-hitbox/util/get-reorder-destination-index";
import { announce } from "@atlaskit/pragmatic-drag-and-drop-live-region";
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  CaretDown,
  Copy,
  DotsSixVertical,
  LinkSimple,
  Trash,
} from "@/components/icons";
import {
  FIELD_TYPES,
  bumpVersion,
  hasErrors,
  lintSchema,
  moveField,
  moveItem,
  slug,
  uniqueId,
  type Column,
  type Field,
  type FieldType,
  type FormData,
  type FormSchema,
  type LintIssue,
  type Section,
} from "@iinone/core/forms";
import { KNOWN_FIELDS } from "@iinone/core/bridge";
import { saveTemplate } from "@/app/actions";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { useToast } from "@/components/Toast";
import { Callout } from "@/components/ui";

const NEEDS_OPTIONS: FieldType[] = ["select", "multiselect"];

/** What each answer type looks like to the person filling the form in. */
const FIELD_HINTS: Record<FieldType, string> = {
  text: "one line",
  textarea: "a paragraph",
  richtext: "headings, bullets, bold",
  number: "with an optional unit",
  date: "date picker",
  select: "dropdown, one answer",
  multiselect: "tick several",
  boolean: "a single tick box",
  table: "rows the author adds",
  static: "read, not answered",
};

type View = "build" | "preview" | "document";

/*
  Undo history over immutable snapshots. Edits made within half a second of
  each other collapse into one step, so ⌘Z takes back a word, not a letter.
  Bookkeeping lives in refs and runs outside React's updater so Strict Mode's
  double invoke cannot record an edit twice.
*/
function useHistory<T>(initial: T) {
  const [state, setState] = useState(initial);
  const [depth, setDepth] = useState({ past: 0, future: 0 });
  const current = useRef(initial);
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const lastEdit = useRef(0);

  const set = useCallback((fn: (prev: T) => T) => {
    const prev = current.current;
    const next = fn(prev);
    if (next === prev) return;
    const now = Date.now();
    if (now - lastEdit.current > 500) past.current = [...past.current.slice(-49), prev];
    lastEdit.current = now;
    future.current = [];
    current.current = next;
    setState(next);
    setDepth({ past: past.current.length, future: 0 });
  }, []);

  const step = useCallback((from: T[], to: T[]) => {
    const target = from.pop();
    if (target === undefined) return;
    to.push(current.current);
    current.current = target;
    lastEdit.current = 0;
    setState(target);
    setDepth({ past: past.current.length, future: future.current.length });
  }, []);

  const undo = useCallback(() => step(past.current, future.current), [step]);
  const redo = useCallback(() => step(future.current, past.current), [step]);

  return {
    state,
    set,
    undo,
    redo,
    canUndo: depth.past > 0,
    canRedo: depth.future > 0,
  };
}

type DragKind = "section" | "field";
type DragData = { kind: DragKind; id: string; index: number };

/*
  A row that can be dragged by its handle and dropped on, with the closest
  edge exposed for the insertion line. A section row also takes a dropped
  question, filing it at the end of that section.
*/
function useSortable(kind: DragKind, id: string, index: number) {
  const ref = useRef<HTMLLIElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const [edge, setEdge] = useState<Edge | null>(null);
  const [into, setInto] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const data: DragData = { kind, id, index };
    return combine(
      draggable({
        element: el,
        dragHandle: handle.current ?? undefined,
        getInitialData: () => data,
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) =>
          source.data.id !== id &&
          (source.data.kind === kind || (kind === "section" && source.data.kind === "field")),
        getData: ({ input, element }) =>
          attachClosestEdge(data, { input, element, allowedEdges: ["top", "bottom"] }),
        onDrag: ({ self, source }) => {
          if (source.data.kind === kind) setEdge(extractClosestEdge(self.data));
          else setInto(true);
        },
        onDragLeave: () => {
          setEdge(null);
          setInto(false);
        },
        onDrop: () => {
          setEdge(null);
          setInto(false);
        },
      }),
    );
  }, [kind, id, index]);

  return { ref, handle, edge, into, dragging };
}

const EdgeLine = ({ edge }: { edge: Edge | null }) =>
  edge ? (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-primary ${edge === "top" ? "top-0" : "bottom-0"}`}
    />
  ) : null;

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
  const history = useHistory(initialSchema);
  const { state: schema, set: edit, undo, redo } = history;
  const [name, setName] = useState(initialName);
  const [activeId, setActiveId] = useState(initialSchema.sections[0]?.id ?? "");
  const [openField, setOpenField] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<View>("build");
  const [documentSeen, setDocumentSeen] = useState(false);
  const [previewData, setPreviewData] = useState<FormData>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftType, setDraftType] = useState<FieldType>("text");
  const [pending, start] = useTransition();
  const { confirm } = useToast();

  // Typing stays instant; lint and the previews catch up a frame later.
  const shown = useDeferredValue(schema);

  const section = schema.sections.find((s) => s.id === activeId) ?? schema.sections[0];
  const allFields = useMemo(() => schema.sections.flatMap((s) => s.fields), [schema]);
  const issues = useMemo(() => lintSchema(shown), [shown]);
  const blocked = hasErrors(issues);
  const issuesFor = (fieldId: string) => issues.filter((i) => i.fieldId === fieldId);
  const sectionIssueCount = (sectionId: string) =>
    issues.filter((i) => i.sectionId === sectionId && i.level === "error").length;
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");

  // Leaving with unpublished changes loses them; the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ⌘Z / ⇧⌘Z over the template. Inside the preview the browser keeps its own
  // text undo: those answers are scratch, not part of the template.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if ((e.target as HTMLElement | null)?.closest?.("[data-preview]")) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      setDirty(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const change = useCallback(
    (fn: (draft: FormSchema) => FormSchema) => {
      edit(fn);
      setDirty(true);
      setNotice(null);
    },
    [edit],
  );

  const patchSection = (id: string, fn: (s: Section) => Section) =>
    change((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? fn(s) : s)) }));

  // Callers reassign `s.fields`/`s.title` on a shallow copy; nothing nested is mutated.
  const editSection = (fn: (s: Section) => void) =>
    patchSection(section.id, (s) => {
      const copy = { ...s };
      fn(copy);
      return copy;
    });

  const editField = (fieldId: string, fn: (f: Field) => void) =>
    change((d) => ({
      ...d,
      sections: d.sections.map((s) =>
        s.fields.some((f) => f.id === fieldId)
          ? {
              ...s,
              fields: s.fields.map((f) => {
                if (f.id !== fieldId) return f;
                const copy = structuredClone(f);
                fn(copy);
                return copy;
              }),
            }
          : s,
      ),
    }));

  const addSection = () => {
    const id = uniqueSectionId(schema, `section-${schema.sections.length + 1}`);
    change((d) => ({
      ...d,
      sections: [...d.sections, { id, title: `Section ${d.sections.length + 1}`, fields: [] }],
    }));
    setActiveId(id);
  };

  const addField = (type: FieldType, label = type === "static" ? "Guidance" : "New question") => {
    if (!section) return;
    const id = uniqueId(schema, slug(label));
    const field: Field = { id, label, type };
    if (NEEDS_OPTIONS.includes(type)) field.options = ["Yes", "No"];
    if (type === "table") field.columns = [{ id: "column-1", label: "Column 1", type: "text" }];
    if (type === "static") field.body = "Explain what the author needs to know here.";
    patchSection(section.id, (s) => ({ ...s, fields: [...s.fields, field] }));
    setFocusId(id);
    return id;
  };

  const duplicateField = (f: Field, at: number) => {
    const copy = structuredClone(f);
    copy.id = uniqueId(schema, f.id);
    copy.label = `${f.label} (copy)`;
    patchSection(section.id, (s) => ({ ...s, fields: s.fields.toSpliced(at + 1, 0, copy) }));
    setOpenField(copy.id);
  };

  const moveFieldTo = (fieldId: string, sectionId: string) =>
    change((d) => moveField(d, fieldId, sectionId));

  const reorderSection = (from: number, to: number) => {
    if (to < 0 || to >= schema.sections.length) return;
    change((d) => ({ ...d, sections: moveItem(d.sections, from, to) }));
    announce(`Section moved to position ${to + 1} of ${schema.sections.length}.`);
  };

  const reorderField = (from: number, to: number) => {
    if (!section || to < 0 || to >= section.fields.length) return;
    patchSection(section.id, (s) => ({ ...s, fields: moveItem(s.fields, from, to) }));
    announce(`Question moved to position ${to + 1} of ${section.fields.length}.`);
  };

  // One monitor turns any drop into a move; the arrow keys share the same helpers.
  const sectionId = section?.id;
  useEffect(
    () =>
      monitorForElements({
        onDrop({ source, location }) {
          const target = location.current.dropTargets[0];
          if (!target) return;
          const s = source.data as DragData;
          const t = target.data as DragData;
          if (s.kind === "field" && t.kind === "section") {
            change((d) => moveField(d, s.id, t.id));
            announce(`Question moved to another section.`);
            return;
          }
          if (s.kind !== t.kind) return;
          const to = getReorderDestinationIndex({
            startIndex: s.index,
            indexOfTarget: t.index,
            closestEdgeOfTarget: extractClosestEdge(target.data),
            axis: "vertical",
          });
          if (s.kind === "section") change((d) => ({ ...d, sections: moveItem(d.sections, s.index, to) }));
          else if (sectionId)
            change((d) => ({
              ...d,
              sections: d.sections.map((x) =>
                x.id === sectionId ? { ...x, fields: moveItem(x.fields, s.index, to) } : x,
              ),
            }));
          announce(`Moved to position ${to + 1}.`);
        },
      }),
    [change, sectionId],
  );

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
      if (next !== schema) edit(() => next);
      setDirty(false);
      setNotice(
        next.version !== schema.version
          ? `Published as v${next.version} — the version was raised because ${inUse} record${inUse === 1 ? "" : "s"} already use this template.`
          : `Published as v${next.version}.`,
      );
    });

  const show = (v: View) => {
    setView(v);
    if (v === "document") setDocumentSeen(true);
  };

  const segment = (v: View, label: string, extra = "") => (
    <button
      key={v}
      type="button"
      className={`btn btn-sm ${view === v ? "" : "btn-quiet"} ${extra}`}
      aria-pressed={view === v}
      onClick={() => show(v)}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="panel no-print">
        <div className="panel-head">
          <h1 className="eyebrow">Template builder</h1>
          <span className="stamp">
            {inUse} record{inUse === 1 ? "" : "s"} use this template
          </span>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-[1fr_110px] sm:items-end xl:grid-cols-[1fr_110px_auto]">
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
              onChange={(e) => change((d) => ({ ...d, version: e.target.value }))}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
            <span className="flex" role="group" aria-label="History">
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  undo();
                  setDirty(true);
                }}
                disabled={!history.canUndo}
                aria-label="Undo"
                title="Undo (⌘Z)"
              >
                <ArrowUUpLeft size={14} aria-hidden />
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => {
                  redo();
                  setDirty(true);
                }}
                disabled={!history.canRedo}
                aria-label="Redo"
                title="Redo (⇧⌘Z)"
              >
                <ArrowUUpRight size={14} aria-hidden />
              </button>
            </span>
            <span className="flex gap-1" role="group" aria-label="View">
              {segment("build", "Build")}
              {segment("preview", "Preview", "xl:hidden")}
              {segment("document", "Document")}
            </span>
            {view === "document" && <PrintButton />}
            <button
              className="btn btn-sm"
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
                        show("build");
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
          <p className="border-t border-outline-variant px-4 py-2 text-sm text-pen-green" role="status">{notice}</p>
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

      {/* The whole document, top to bottom, as it prints. Mounted on first
          open and kept mounted so switching back does not reset it. */}
      {documentSeen && (
        <div hidden={view !== "document"}>
          <DocumentView
            schema={shown}
            data={previewData}
            showHidden
            header={{
              title: name,
              reference: `v${shown.version}`,
              client: "Template preview — not a client record",
              meta: `${shown.sections.length} section${shown.sections.length === 1 ? "" : "s"} · ${allFields.length} question${allFields.length === 1 ? "" : "s"}`,
            }}
          />
        </div>
      )}

      <div
        hidden={view === "document"}
        className="grid grid-cols-1 gap-4 xl:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]"
      >
        {/* Sections */}
        <aside className={`panel self-start ${view === "preview" ? "hidden xl:block" : ""}`}>
          <div className="panel-head">
            <span className="eyebrow">Sections</span>
            <span className="stamp">drag to reorder</span>
          </div>
          <ul>
            {schema.sections.map((s, i) => (
              <SectionRow
                key={s.id}
                section={s}
                index={i}
                active={section?.id === s.id}
                errors={sectionIssueCount(s.id)}
                onSelect={() => setActiveId(s.id)}
                onReorder={(to) => reorderSection(i, to)}
              />
            ))}
          </ul>
          <div className="bg-ground p-2">
            <button className="btn btn-quiet w-full justify-center" onClick={addSection}>
              Add section
            </button>
          </div>
        </aside>

        {/* Questions in the active section */}
        <section className={`panel self-start ${view === "preview" ? "hidden xl:block" : ""}`}>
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
                    onChange={(e) => editSection((s) => void (s.intro = e.target.value || undefined))}
                  />
                </div>
                {schema.sections.length > 1 && (
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      if (
                        !(await confirm(`Delete “${section.title}” and its ${section.fields.length} question(s)?`, {
                          tone: "danger",
                          confirmLabel: "Delete",
                        }))
                      )
                        return;
                      const rest = schema.sections.filter((s) => s.id !== section.id);
                      change((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== section.id) }));
                      setActiveId(rest[0]?.id ?? "");
                    }}
                  >
                    Delete section
                  </button>
                )}
              </div>

              <ul className="divide-y divide-outline-variant">
                {section.fields.map((f, i) => (
                  <FieldRow
                    key={f.id}
                    field={f}
                    index={i}
                    open={openField === f.id}
                    issues={issuesFor(f.id)}
                    linked={KNOWN_FIELDS[f.id]}
                    onLabel={(label) => editField(f.id, (x) => void (x.label = label))}
                    onFocus={() => setFocusId(f.id)}
                    onToggle={() => setOpenField(openField === f.id ? null : f.id)}
                    onDuplicate={() => duplicateField(f, i)}
                    onReorder={(to) => reorderField(i, to)}
                    onDelete={async () => {
                      const linked = KNOWN_FIELDS[f.id];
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
                    {openField === f.id && (
                      <FieldEditor
                        field={f}
                        allFields={allFields.filter((x) => x.id !== f.id)}
                        sections={schema.sections}
                        currentSectionId={section.id}
                        issues={issuesFor(f.id)}
                        linked={KNOWN_FIELDS[f.id]}
                        onChange={(fn) => editField(f.id, fn)}
                        onMove={(sectionId) => moveFieldTo(f.id, sectionId)}
                      />
                    )}
                  </FieldRow>
                ))}
                {section.fields.length === 0 && (
                  <li className="px-3 py-4 text-sm text-muted">
                    No questions in this section yet. Type the first one below.
                  </li>
                )}
              </ul>

              {/* Type a question, pick how it is answered, Enter. Focus stays put
                  so a whole section can be rattled off without touching the mouse. */}
              <form
                className="flex flex-wrap gap-2 bg-ground p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const label = draft.trim();
                  if (!label) return;
                  addField(draftType, label);
                  setDraft("");
                }}
              >
                <input
                  className="input input-dense min-w-[12rem] flex-1"
                  aria-label="New question"
                  placeholder="Type a question and press Enter"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <select
                  className="input input-dense w-auto"
                  aria-label="Answer type for the new question"
                  value={draftType}
                  onChange={(e) => setDraftType(e.target.value as FieldType)}
                >
                  {(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => (
                    <option key={t} value={t}>
                      {FIELD_TYPES[t]} — {FIELD_HINTS[t]}
                    </option>
                  ))}
                </select>
                <button className="btn btn-sm" type="submit" disabled={!draft.trim()}>
                  Add
                </button>
              </form>
            </>
          )}
        </section>

        {/* Live preview: the section being edited, the open question outlined. */}
        <section
          data-preview
          className={`self-start xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto ${
            view === "preview" ? "" : "hidden xl:block"
          }`}
        >
          <div className="panel-head panel mb-3">
            <span className="eyebrow">Live preview</span>
            <span className="stamp">Fully interactive · nothing is saved</span>
          </div>
          <SchemaForm
            previewOnly
            cycleId=""
            templateKey={templateKey}
            schema={shown}
            initialData={{}}
            onDataChange={setPreviewData}
            canEdit
            submittedAt={null}
            activeSection={section?.id}
            onSectionChange={setActiveId}
            focusField={openField ?? focusId}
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

/** Arrow keys on a drag handle reorder without a mouse. */
const arrowReorder = (index: number, onReorder: (to: number) => void) => (e: React.KeyboardEvent) => {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  e.preventDefault();
  onReorder(e.key === "ArrowUp" ? index - 1 : index + 1);
};

function SectionRow({
  section: s,
  index,
  active,
  errors,
  onSelect,
  onReorder,
}: {
  section: Section;
  index: number;
  active: boolean;
  errors: number;
  onSelect: () => void;
  onReorder: (to: number) => void;
}) {
  const { ref, handle, edge, into, dragging } = useSortable("section", s.id, index);
  return (
    <li
      ref={ref}
      className={`relative flex items-center border-b border-outline-variant last:border-b-0 ${
        dragging ? "opacity-40" : ""
      } ${into ? "bg-primary/10" : ""}`}
    >
      <EdgeLine edge={edge} />
      <button
        ref={handle}
        type="button"
        className="stamp cursor-grab touch-none px-1.5 py-2 hover:text-ink"
        aria-label={`Reorder ${s.title || "untitled section"}: drag, or press the arrow keys`}
        onKeyDown={arrowReorder(index, onReorder)}
      >
        <DotsSixVertical size={14} aria-hidden />
      </button>
      <button
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={`min-w-0 flex-1 truncate py-2 pr-3 text-left text-sm ${
          active ? "font-medium text-primary" : "hover:text-ink"
        }`}
      >
        {s.title || <span className="text-faint">Untitled</span>}
        <span className="stamp ml-2">{s.fields.length}</span>
        {errors > 0 && <span className="stamp ml-1 text-pen-red">{errors} !</span>}
      </button>
      {active && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />}
    </li>
  );
}

function FieldRow({
  field: f,
  index,
  open,
  issues,
  linked,
  onLabel,
  onFocus,
  onToggle,
  onDuplicate,
  onReorder,
  onDelete,
  children,
}: {
  field: Field;
  index: number;
  open: boolean;
  issues: LintIssue[];
  linked?: string;
  onLabel: (label: string) => void;
  onFocus: () => void;
  onToggle: () => void;
  onDuplicate: () => void;
  onReorder: (to: number) => void;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const { ref, handle, edge, dragging } = useSortable("field", f.id, index);
  const bad = issues.some((i) => i.level === "error");
  return (
    <li ref={ref} className={`relative ${dragging ? "opacity-40" : ""}`}>
      <EdgeLine edge={edge} />
      <div className="flex items-center gap-1 py-1 pl-1 pr-2">
        <button
          ref={handle}
          type="button"
          className="stamp cursor-grab touch-none px-1 py-1.5 hover:text-ink"
          aria-label={`Reorder ${f.label || "question"}: drag, or press the arrow keys`}
          onKeyDown={arrowReorder(index, onReorder)}
        >
          <DotsSixVertical size={14} aria-hidden />
        </button>
        <input
          className="min-w-0 flex-1 rounded-sm bg-transparent px-1.5 py-1 text-sm font-medium placeholder:font-normal placeholder:text-faint hover:bg-primary/5 focus:bg-surface-container focus:outline-none focus:ring-2 focus:ring-primary/40"
          aria-label={`Wording of question ${index + 1}`}
          placeholder="Unworded question"
          value={f.label}
          onChange={(e) => onLabel(e.target.value)}
          onFocus={onFocus}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onToggle();
            }
          }}
        />
        <span className="hidden items-center gap-1 sm:flex">
          {f.required && <span className="text-pen-red" title="Required">*</span>}
          <span className="stamp">{FIELD_TYPES[f.type]}</span>
          {f.visibleWhen && <span className="stamp text-pen-blue">conditional</span>}
          {linked && (
            <span className="stamp inline-flex items-center gap-1 text-pen-green" title={linked}>
              <LinkSimple size={10} aria-hidden /> linked
            </span>
          )}
        </span>
        {issues.length > 0 && (
          <span className={`stamp ${bad ? "text-pen-red" : "text-pen-amber"}`}>{issues.length} to fix</span>
        )}
        <button
          type="button"
          className="stamp px-1 hover:text-ink"
          aria-label={`Duplicate ${f.label || "question"}`}
          title="Duplicate"
          onClick={onDuplicate}
        >
          <Copy size={12} aria-hidden />
        </button>
        <button
          type="button"
          className="stamp px-1 hover:text-pen-red"
          aria-label={`Delete ${f.label || "question"}`}
          title="Delete"
          onClick={onDelete}
        >
          <Trash size={12} aria-hidden />
        </button>
        <button
          type="button"
          className={`stamp px-1 transition-transform duration-150 hover:text-ink ${open ? "rotate-180" : ""}`}
          aria-expanded={open}
          aria-label={`${open ? "Close" : "Open"} settings for ${f.label || "question"}`}
          title="Settings"
          onClick={onToggle}
        >
          <CaretDown size={14} aria-hidden />
        </button>
      </div>
      {children}
    </li>
  );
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
    <div className="grid gap-3 border-t border-outline-variant bg-ground p-3 sm:grid-cols-2">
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
          {(Object.keys(FIELD_TYPES) as FieldType[]).map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPES[t]} — {FIELD_HINTS[t]}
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
            onChange={(e) => onChange((x) => void (x.help = e.target.value || undefined))}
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
            className="input input-dense w-auto flex-1"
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
              className="input input-dense w-auto flex-1"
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
          <p className="help mt-1">Or drag the question onto a section in the list.</p>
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
              className="input input-dense flex-1"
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
              className="input input-dense w-28"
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
              type="button"
              className="stamp px-1 hover:text-pen-red"
              aria-label={`Remove column ${c.label}`}
              onClick={() => onChange(columns.filter((_, j) => j !== i))}
            >
              <Trash size={12} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn btn-quiet btn-sm mt-2"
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
