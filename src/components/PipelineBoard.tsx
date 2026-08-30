"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { moveLead, updateLead } from "@/app/actions";
import { SCHEME_NAMES } from "@/lib/domain";
import { ageInDays, staleReason, summarise, type BoardStage } from "@/lib/pipeline";
import { fmtMoney } from "@/components/ui";

export type LeadView = {
  id: string;
  reference: string;
  client: string;
  sector: string;
  state: string;
  stageId: string | null;
  stageEnteredAt: Date | null;
  estimatedValue: number;
  source: string;
  nextAction: string;
  nextActionAt: Date | null;
  lostReason: string;
  scopeStatement: string;
  standards: string[];
  ownerId: string | null;
  ownerName: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
};

const PEN_VAR: Record<string, string> = {
  blue: "var(--color-pen-blue)",
  green: "var(--color-pen-green)",
  amber: "var(--color-pen-amber)",
  red: "var(--color-pen-red)",
  muted: "var(--color-faint)",
};

export function PipelineBoard({
  stages,
  leads,
  users,
  canEdit,
}: {
  stages: BoardStage[];
  leads: LeadView[];
  users: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const move = (cycleId: string, stageId: string) => {
    setError(null);
    start(async () => {
      const result = await moveLead(cycleId, stageId);
      if (result && "error" in result && result.error) setError(result.error);
    });
  };

  return (
    <div className="space-y-3">
      {error && (
        <p className="panel border-pen-red bg-wash-red px-7 py-3.5 text-sm text-pen-red">
          {error}
        </p>
      )}

      <div className="flex gap-3 overflow-x-auto pb-3">
        {stages.map((stage) => {
          const col = summarise(stage, leads);
          const hot = overStage === stage.id && dragId !== null;
          const accent = PEN_VAR[stage.pen] ?? PEN_VAR.blue;

          return (
            <section
              key={stage.id}
              onDragOver={(e) => {
                if (!canEdit) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOverStage(stage.id);
              }}
              onDragLeave={() => setOverStage((s) => (s === stage.id ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOverStage(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id) move(id, stage.id);
              }}
              className={`flex w-[290px] shrink-0 flex-col rounded-2xl transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${
                hot
                  ? "bg-secondary-container ring-2 ring-primary"
                  : "bg-surface-container-low"
              }`}
            >
              {/* Column header: the funnel's shape is readable straight across. */}
              <header className="rounded-t-2xl px-4 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="truncate text-sm font-medium" title={stage.name}>
                    {stage.name}
                  </h2>
                  <span
                    className={`num text-sm ${col.overLimit ? "text-pen-red" : "text-muted"}`}
                  >
                    {col.count}
                    {stage.wipLimit > 0 && `/${stage.wipLimit}`}
                  </span>
                </div>

                <div className="mt-1.5 flex items-baseline justify-between">
                  <span className="num text-base">{fmtMoney(col.value)}</span>
                  {stage.kind === "OPEN" && (
                    <span className="stamp" title="Weighted by this column's win probability">
                      {fmtMoney(col.weighted)} wtd
                    </span>
                  )}
                </div>

                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface"
                  title={`${stage.probability}% win probability`}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${stage.probability}%`, background: accent }}
                  />
                </div>

                {col.overLimit && (
                  <p className="mt-1.5 text-xs text-pen-red">
                    Over the {stage.wipLimit}-lead limit for this column.
                  </p>
                )}
              </header>

              <div className="flex-1 space-y-2.5 px-3 pb-3">
                {col.leads.length === 0 && (
                  <p className="px-1 py-6 text-center text-xs text-outline">
                    {hot ? "Drop here" : "Nothing here"}
                  </p>
                )}

                {col.leads.map((l) => {
                  const lead = leads.find((x) => x.id === l.id)!;
                  const stale = staleReason(l, stage);
                  return (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      stage={stage}
                      stages={stages}
                      users={users}
                      accent={accent}
                      stale={stale}
                      canEdit={canEdit}
                      dragging={dragId === lead.id}
                      pending={pending}
                      open={openId === lead.id}
                      onToggle={() => setOpenId(openId === lead.id ? null : lead.id)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", lead.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(lead.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverStage(null);
                      }}
                      onMove={(stageId) => move(lead.id, stageId)}
                    />
                  );
                })}
              </div>

              {stage.guidance && (
                <p className="px-4 pb-4 text-xs leading-snug text-on-surface-variant">
                  {stage.guidance}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function LeadCard({
  lead,
  stage,
  stages,
  users,
  accent,
  stale,
  canEdit,
  dragging,
  pending,
  open,
  onToggle,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  lead: LeadView;
  stage: BoardStage;
  stages: BoardStage[];
  users: { id: string; name: string }[];
  accent: string;
  stale: string | null;
  canEdit: boolean;
  dragging: boolean;
  pending: boolean;
  open: boolean;
  onToggle: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onMove: (stageId: string) => void;
}) {
  const age = ageInDays(lead.stageEnteredAt);

  return (
    <article
      draggable={canEdit}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      style={{ borderLeftColor: stale ? "var(--color-pen-red)" : accent }}
      className={`overflow-hidden rounded-xl border-l-4 bg-surface shadow-sm transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] hover:shadow-md ${
        dragging ? "opacity-40" : ""
      } ${canEdit ? "cursor-grab active:cursor-grabbing" : ""} ${pending ? "opacity-60" : ""}`}
    >
      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="stamp">{lead.reference}</span>
          <span className="num text-sm font-medium">{fmtMoney(lead.estimatedValue)}</span>
        </div>

        <Link
          href={`/cycles/${lead.id}`}
          className="mt-0.5 block text-sm font-medium leading-snug hover:underline"
        >
          {lead.client}
        </Link>

        {lead.standards.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {lead.standards.map((s) => (
              <span key={s} className="tag bg-surface-container-low text-on-surface-variant">
                {SCHEME_NAMES[s] ?? s}
              </span>
            ))}
          </div>
        )}

        {lead.nextAction && (
          <p className="mt-2 text-xs leading-snug text-muted">{lead.nextAction}</p>
        )}

        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="stamp">{lead.ownerName ?? "Unassigned"}</span>
          <span className={`stamp ${stale ? "text-pen-red" : ""}`}>
            {stale ?? (age === 0 ? "Today" : `${age}d in column`)}
          </span>
        </div>

        {stage.kind === "LOST" && lead.lostReason && (
          <p className="mt-2 border-l-2 border-pen-red pl-2 text-xs leading-snug text-muted">
            {lead.lostReason}
          </p>
        )}
      </div>

      {canEdit && (
        <div className="flex items-center gap-1 bg-surface-container px-3 py-1.5">
          {/* Dragging is mouse-only, so the same move is always available here. */}
          <label className="sr-only" htmlFor={`move-${lead.id}`}>
            Move {lead.client} to another column
          </label>
          <select
            id={`move-${lead.id}`}
            value={stage.id}
            onChange={(e) => onMove(e.target.value)}
            className="min-w-0 flex-1 cursor-pointer rounded-full border-none bg-transparent px-2 py-1 text-xs text-on-surface-variant hover:bg-primary/10"
          >
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            onClick={onToggle}
            aria-expanded={open}
            className="stamp px-1.5 py-0.5 hover:text-ink"
          >
            {open ? "Close" : "Edit"}
          </button>
        </div>
      )}

      {open && <LeadEditor lead={lead} users={users} isLost={stage.kind === "LOST"} />}
    </article>
  );
}

function LeadEditor({
  lead,
  users,
  isLost,
}: {
  lead: LeadView;
  users: { id: string; name: string }[];
  isLost: boolean;
}) {
  const [state, formAction, pending] = useActionState(updateLead.bind(null, lead.id), null);

  return (
    <form action={formAction} className="space-y-3 bg-surface-container p-4">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`value-${lead.id}`}>
            Value
          </label>
          <input
            id={`value-${lead.id}`}
            name="estimatedValue"
            type="number"
            min={0}
            defaultValue={lead.estimatedValue}
            className="input input-dense"
          />
        </div>
        <div>
          <label className="label" htmlFor={`owner-${lead.id}`}>
            Owner
          </label>
          <select id={`owner-${lead.id}`} name="ownerId" defaultValue={lead.ownerId ?? ""} className="input input-dense">
            <option value="">Unassigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="label" htmlFor={`source-${lead.id}`}>
          Where it came from
        </label>
        <input id={`source-${lead.id}`} name="source" defaultValue={lead.source} className="input input-dense" />
      </div>

      <fieldset>
        <legend className="label">Standards of interest</legend>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {Object.entries(SCHEME_NAMES).map(([id, name]) => (
            <label key={id} className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                name="standards"
                value={id}
                defaultChecked={lead.standards.includes(id)}
                className="accent-primary"
              />
              {name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-[1fr_130px] gap-2">
        <div>
          <label className="label" htmlFor={`action-${lead.id}`}>
            Next action
          </label>
          <input id={`action-${lead.id}`} name="nextAction" defaultValue={lead.nextAction} className="input input-dense" />
        </div>
        <div>
          <label className="label" htmlFor={`actionAt-${lead.id}`}>
            By
          </label>
          <input
            id={`actionAt-${lead.id}`}
            name="nextActionAt"
            type="date"
            defaultValue={lead.nextActionAt ? lead.nextActionAt.toISOString().slice(0, 10) : ""}
            className="input input-dense"
          />
        </div>
      </div>

      <div>
        <label className="label" htmlFor={`scope-${lead.id}`}>
          Scope being discussed
        </label>
        <textarea
          id={`scope-${lead.id}`}
          name="scopeStatement"
          defaultValue={lead.scopeStatement}
          className="input min-h-16"
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor={`contact-${lead.id}`}>
            Contact
          </label>
          <input id={`contact-${lead.id}`} name="contactName" defaultValue={lead.contactName} className="input input-dense" />
        </div>
        <div>
          <label className="label" htmlFor={`email-${lead.id}`}>
            Email
          </label>
          <input id={`email-${lead.id}`} name="contactEmail" type="email" defaultValue={lead.contactEmail} className="input input-dense" />
        </div>
      </div>
      <input type="hidden" name="contactPhone" defaultValue={lead.contactPhone} />

      {isLost && (
        <div>
          <label className="label" htmlFor={`lost-${lead.id}`}>
            Why it was lost
          </label>
          <textarea
            id={`lost-${lead.id}`}
            name="lostReason"
            defaultValue={lead.lostReason}
            className="input min-h-16"
            placeholder="Price, timing, competitor, scope we are not accredited for…"
          />
        </div>
      )}
      {!isLost && <input type="hidden" name="lostReason" defaultValue={lead.lostReason} />}

      <div className="flex items-center gap-2">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save lead"}
        </button>
        {state && "error" in state && <span className="text-xs text-pen-red">{state.error}</span>}
        {state && "saved" in state && <span className="text-xs text-pen-green">Saved.</span>}
      </div>
    </form>
  );
}
