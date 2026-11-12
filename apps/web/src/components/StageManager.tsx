"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { CaretDown, CaretUp, Plus, SlidersHorizontal, Trash, X } from "@/components/icons";
import { archiveStage, createStage, reorderStage, updateStage } from "@/app/actions";
import { STAGE_KINDS } from "@iinone/core/pipeline";
import { STATES, type State } from "@iinone/core/domain";
import { useToast } from "@/components/Toast";
import { Callout, Req, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionForm";

export type StageRow = {
  id: string;
  name: string;
  order: number;
  probability: number;
  pen: string;
  kind: string;
  mapsToState: string;
  wipLimit: number;
  staleAfter: number;
  guidance: string;
  leadCount: number;
};

const PENS = ["teal", "blue", "indigo", "violet", "green", "amber", "red", "muted"] as const;

const PEN_VAR: Record<string, string> = {
  teal: "var(--color-pen-teal)",
  blue: "var(--color-pen-blue)",
  indigo: "var(--color-pen-indigo)",
  violet: "var(--color-pen-violet)",
  green: "var(--color-pen-green)",
  amber: "var(--color-pen-amber)",
  red: "var(--color-pen-red)",
  muted: "var(--color-faint)",
};

/** The lifecycle states a column is allowed to drive. Everything later in the
 *  certification lifecycle is reached through its own guarded transitions. */
const MAPPABLE: State[] = ["APPLICATION", "REFUSED"];

/**
 * The funnel's shape is configuration, not a destination — you change it while
 * looking at the board, then close it. So: one drawer, a rail of the columns in
 * board order on the left and the selected column's settings on the right. No
 * page, no accordion, no separate "add" form — the new column is just another
 * item on the rail.
 */
export function StageManager({ stages }: { stages: StageRow[] }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { confirm } = useToast();
  const run = useAction();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // "new" is a valid selection; null falls back to the first column.
  const selected = picked === "new" ? null : stages.find((s) => s.id === picked) ?? stages[0] ?? null;
  const isNew = picked === "new" || (selected === null && stages.length === 0);

  return (
    <>
      <button className="btn btn-quiet" type="button" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={16} aria-hidden />
        Edit columns
      </button>

      <dialog
        ref={ref}
        onClose={() => setOpen(false)}
        className="sheet w-[min(52rem,100vw)]"
        aria-labelledby="stage-sheet-title"
      >
        <div className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Pipeline columns</p>
              <h2 id="stage-sheet-title" className="mt-0.5 text-xl font-semibold tracking-tight">
                Shape the funnel to how you sell
              </h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">
                Rename, reorder and recolour freely. The one thing a column cannot do is invent a
                certification state — it may only convert a lead to an application, or refuse it.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          {error && (
            <div className="border-b border-outline-variant px-6 py-3">
              <Callout tone="danger">{error}</Callout>
            </div>
          )}

          <div className="flex min-h-0 flex-1">
            {/* The rail — board order, top to bottom. */}
            <div className="flex w-60 shrink-0 flex-col border-r border-outline-variant bg-ground">
              <ol className="min-h-0 flex-1 overflow-y-auto p-2">
                {stages.map((s, i) => {
                  const on = !isNew && s.id === selected?.id;
                  return (
                    <li key={s.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => setPicked(s.id)}
                        aria-current={on ? "true" : undefined}
                        className={`flex w-full items-center gap-2.5 rounded-md py-2 pl-2 pr-14 text-left transition-colors ${
                          on ? "bg-secondary-container text-on-secondary-container" : "hover:bg-charcoal-100"
                        }`}
                      >
                        <span
                          className="h-7 w-1 shrink-0 rounded-full"
                          style={{ background: PEN_VAR[s.pen] ?? PEN_VAR.blue }}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{s.name}</span>
                          <span className="num block text-[0.6875rem] text-muted">
                            {s.probability}% · {s.leadCount} lead{s.leadCount === 1 ? "" : "s"}
                            {s.kind !== "OPEN" && ` · ${STAGE_KINDS[s.kind as keyof typeof STAGE_KINDS] ?? s.kind}`}
                          </span>
                        </span>
                      </button>

                      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 flex-col opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          disabled={i === 0 || pending}
                          onClick={() => start(async () => void (await run(() => reorderStage(s.id, "up"))))}
                          className="rounded-xs px-1 text-muted hover:bg-charcoal-200 hover:text-ink disabled:opacity-25"
                        >
                          <CaretUp size={13} aria-hidden />
                          <span className="sr-only">Move {s.name} earlier</span>
                        </button>
                        <button
                          type="button"
                          disabled={i === stages.length - 1 || pending}
                          onClick={() => start(async () => void (await run(() => reorderStage(s.id, "down"))))}
                          className="rounded-xs px-1 text-muted hover:bg-charcoal-200 hover:text-ink disabled:opacity-25"
                        >
                          <CaretDown size={13} aria-hidden />
                          <span className="sr-only">Move {s.name} later</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="border-t border-outline-variant p-2">
                <button
                  type="button"
                  onClick={() => setPicked("new")}
                  aria-current={isNew ? "true" : undefined}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm font-semibold transition-colors ${
                    isNew
                      ? "bg-secondary-container text-on-secondary-container"
                      : "text-muted hover:bg-charcoal-100 hover:text-ink"
                  }`}
                >
                  <Plus size={15} aria-hidden />
                  New column
                </button>
              </div>
            </div>

            <div className="min-w-0 flex-1 overflow-y-auto">
              <StageForm
                key={isNew ? "new" : selected!.id}
                stage={isNew ? null : selected}
                onCreated={(id) => setPicked(id)}
                onRemove={async (s) => {
                  if (
                    !(await confirm(`Remove the “${s.name}” column? Leads already in it must be moved first.`, {
                      tone: "danger",
                      confirmLabel: "Remove",
                    }))
                  )
                    return;
                  start(async () => {
                    const result = await archiveStage(s.id);
                    setError(result?.error ?? null);
                    if (!result?.error) setPicked(null);
                  });
                }}
                busy={pending}
              />
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}

type StageState = { created: string } | { saved: string } | { error: string } | null;
type StageAction = (prev: StageState, formData: FormData) => Promise<StageState>;

function StageForm({
  stage,
  onCreated,
  onRemove,
  busy,
}: {
  stage: StageRow | null;
  onCreated: (id: string) => void;
  onRemove: (stage: StageRow) => void;
  busy: boolean;
}) {
  const action: StageAction = stage ? updateStage.bind(null, stage.id) : createStage;
  const [state, formAction, pending] = useActionState<StageState, FormData>(action, null);

  const { notify } = useToast();
  // A column you just made is the one you want to keep configuring.
  useEffect(() => {
    if (!state) return;
    if ("created" in state) {
      notify("Column added");
      onCreated(state.created);
    } else if ("saved" in state) notify("Column saved");
    else notify(state.error, "danger");
  }, [state, onCreated, notify]);

  return (
    <form action={formAction} className="flex min-h-full flex-col">
      <div className="flex-1 space-y-5 px-6 py-5">
        <div>
          <label className="label" htmlFor="stage-name">
            Column name
            <Req />
          </label>
          <input
            id="stage-name"
            name="name"
            defaultValue={stage?.name ?? ""}
            placeholder="e.g. Site visit booked"
            className="input"
            required
            autoFocus={!stage}
          />
        </div>

        <fieldset>
          <legend className="label">Colour</legend>
          <div className="mt-1 flex gap-2">
            {PENS.map((p) => (
              <label key={p} className="cursor-pointer" title={p}>
                <input
                  type="radio"
                  name="pen"
                  value={p}
                  defaultChecked={(stage?.pen ?? "blue") === p}
                  className="peer sr-only"
                />
                <span
                  className="block h-8 w-8 rounded-md border border-outline-variant ring-primary ring-offset-2 ring-offset-surface-container transition-shadow peer-checked:ring-2 peer-focus-visible:ring-2"
                  style={{ background: PEN_VAR[p] }}
                  aria-hidden
                />
                <span className="sr-only">{p}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="label" htmlFor="stage-prob">
              Win probability
            </label>
            <input
              id="stage-prob"
              name="probability"
              type="number"
              min={0}
              max={100}
              defaultValue={stage?.probability ?? 50}
              className="input"
            />
            <p className="help mt-1">Drives the weighted forecast.</p>
          </div>
          <div>
            <label className="label" htmlFor="stage-wip">
              Lead limit
            </label>
            <input
              id="stage-wip"
              name="wipLimit"
              type="number"
              min={0}
              defaultValue={stage?.wipLimit ?? 0}
              className="input"
            />
            <p className="help mt-1">0 for no limit.</p>
          </div>
          <div>
            <label className="label" htmlFor="stage-stale">
              Flag after (days)
            </label>
            <input
              id="stage-stale"
              name="staleAfter"
              type="number"
              min={0}
              defaultValue={stage?.staleAfter ?? 0}
              className="input"
            />
            <p className="help mt-1">0 to never flag.</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="stage-kind">
              Column behaviour
            </label>
            <select
              id="stage-kind"
              name="kind"
              defaultValue={stage?.kind ?? "OPEN"}
              className="input"
            >
              {Object.entries(STAGE_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="stage-maps">
              Landing here also sets
            </label>
            <select
              id="stage-maps"
              name="mapsToState"
              defaultValue={stage?.mapsToState ?? ""}
              className="input"
            >
              <option value="">Nothing — commercial only</option>
              {MAPPABLE.map((st) => (
                <option key={st} value={st}>
                  {STATES[st]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="help -mt-3">
          A lifecycle state is applied through the normal role and guard checks, which can refuse it.
        </p>

        <div>
          <label className="label" htmlFor="stage-guidance">
            What this column means
          </label>
          <input
            id="stage-guidance"
            name="guidance"
            defaultValue={stage?.guidance ?? ""}
            className="input"
            placeholder="Shown at the foot of the column so the team agrees what belongs here"
          />
        </div>
      </div>

      <footer className="sticky bottom-0 flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {pending ? "Saving…" : stage ? "Save column" : "Add column"}
        </button>

        {stage && (
          <button
            type="button"
            onClick={() => onRemove(stage)}
            disabled={busy}
            className="btn btn-danger ml-auto"
            title={
              stage.leadCount > 0
                ? `${stage.leadCount} lead(s) sit here — move them out first`
                : "Remove this column"
            }
          >
            <Trash size={15} aria-hidden />
            Remove
          </button>
        )}
      </footer>
    </form>
  );
}
