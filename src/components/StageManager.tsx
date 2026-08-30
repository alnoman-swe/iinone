"use client";

import { useState, useTransition } from "react";
import { archiveStage, reorderStage, updateStage } from "@/app/actions";
import { STAGE_KINDS } from "@/lib/pipeline";
import { STATES, type State } from "@/lib/domain";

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

const PENS = ["muted", "blue", "green", "amber", "red"] as const;

const PEN_VAR: Record<string, string> = {
  blue: "var(--color-pen-blue)",
  green: "var(--color-pen-green)",
  amber: "var(--color-pen-amber)",
  red: "var(--color-pen-red)",
  muted: "var(--color-faint)",
};

/** The lifecycle states a column is allowed to drive. Everything later in the
 *  certification lifecycle is reached through its own guarded transitions. */
const MAPPABLE: State[] = ["APPLICATION", "REFUSED"];

export function StageManager({ stages }: { stages: StageRow[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      {error && (
        <p className="panel border-pen-red bg-wash-red px-7 py-3.5 text-sm text-pen-red">
          {error}
        </p>
      )}

      <ul className="panel divide-y divide-outline-variant/60">
        {stages.map((s, i) => (
          <li key={s.id}>
            <div className="flex items-center gap-3 px-7 py-4">
              <span
                className="h-8 w-1 shrink-0"
                style={{ background: PEN_VAR[s.pen] ?? PEN_VAR.blue }}
                aria-hidden
              />

              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => setOpenId(openId === s.id ? null : s.id)}
                aria-expanded={openId === s.id}
              >
                <span className="text-sm font-medium">{s.name}</span>
                <span className="stamp ml-2">{s.probability}%</span>
                {s.kind !== "OPEN" && <span className="stamp ml-2 text-pen-green">{s.kind}</span>}
                {s.mapsToState && (
                  <span className="stamp ml-2 text-pen-blue">
                    → {STATES[s.mapsToState as State] ?? s.mapsToState}
                  </span>
                )}
                <span className="stamp ml-2">
                  {s.leadCount} lead{s.leadCount === 1 ? "" : "s"}
                </span>
              </button>

              <button
                className="stamp px-1 hover:text-ink disabled:opacity-30"
                disabled={i === 0 || pending}
                aria-label={`Move ${s.name} left`}
                onClick={() => start(() => reorderStage(s.id, "up"))}
              >
                ←
              </button>
              <button
                className="stamp px-1 hover:text-ink disabled:opacity-30"
                disabled={i === stages.length - 1 || pending}
                aria-label={`Move ${s.name} right`}
                onClick={() => start(() => reorderStage(s.id, "down"))}
              >
                →
              </button>
              <button
                className="stamp px-1 hover:text-pen-red"
                aria-label={`Remove ${s.name}`}
                onClick={() =>
                  start(async () => {
                    const result = await archiveStage(s.id);
                    setError(result?.error ?? null);
                  })
                }
              >
                ✕
              </button>
            </div>

            {openId === s.id && (
              <form
                action={updateStage.bind(null, s.id)}
                className="grid gap-3 bg-ground p-7 sm:grid-cols-3"
              >
                <div className="sm:col-span-3">
                  <label className="label" htmlFor={`name-${s.id}`}>
                    Column name
                  </label>
                  <input id={`name-${s.id}`} name="name" defaultValue={s.name} className="input input-dense" />
                </div>

                <div>
                  <label className="label" htmlFor={`prob-${s.id}`}>
                    Win probability
                  </label>
                  <input
                    id={`prob-${s.id}`}
                    name="probability"
                    type="number"
                    min={0}
                    max={100}
                    defaultValue={s.probability}
                    className="input input-dense"
                  />
                  <p className="help mt-1">Drives the weighted forecast.</p>
                </div>

                <div>
                  <label className="label" htmlFor={`wip-${s.id}`}>
                    Lead limit
                  </label>
                  <input
                    id={`wip-${s.id}`}
                    name="wipLimit"
                    type="number"
                    min={0}
                    defaultValue={s.wipLimit}
                    className="input input-dense"
                  />
                  <p className="help mt-1">0 for no limit.</p>
                </div>

                <div>
                  <label className="label" htmlFor={`stale-${s.id}`}>
                    Flag after (days)
                  </label>
                  <input
                    id={`stale-${s.id}`}
                    name="staleAfter"
                    type="number"
                    min={0}
                    defaultValue={s.staleAfter}
                    className="input input-dense"
                  />
                  <p className="help mt-1">0 to never flag.</p>
                </div>

                <div>
                  <label className="label" htmlFor={`pen-${s.id}`}>
                    Colour
                  </label>
                  <select id={`pen-${s.id}`} name="pen" defaultValue={s.pen} className="input input-dense">
                    {PENS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label" htmlFor={`kind-${s.id}`}>
                    Column behaviour
                  </label>
                  <select id={`kind-${s.id}`} name="kind" defaultValue={s.kind} className="input input-dense">
                    {Object.entries(STAGE_KINDS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label" htmlFor={`maps-${s.id}`}>
                    Landing here also sets
                  </label>
                  <select
                    id={`maps-${s.id}`}
                    name="mapsToState"
                    defaultValue={s.mapsToState}
                    className="input input-dense"
                  >
                    <option value="">Nothing — commercial only</option>
                    {MAPPABLE.map((st) => (
                      <option key={st} value={st}>
                        {STATES[st]}
                      </option>
                    ))}
                  </select>
                  <p className="help mt-1">
                    Applied through the normal role and guard checks, which can refuse it.
                  </p>
                </div>

                <div className="sm:col-span-3">
                  <label className="label" htmlFor={`guidance-${s.id}`}>
                    What this column means
                  </label>
                  <input
                    id={`guidance-${s.id}`}
                    name="guidance"
                    defaultValue={s.guidance}
                    className="input input-dense"
                    placeholder="Shown at the foot of the column so the team agrees what belongs here"
                  />
                </div>

                <div className="sm:col-span-3">
                  <button className="btn" type="submit">
                    Save column
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
