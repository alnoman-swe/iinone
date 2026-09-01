"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  Filter,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { moveLead, updateLead } from "@/app/actions";
import { SCHEME_NAMES } from "@/lib/domain";
import { ageInDays, staleReason, summarise, type BoardStage } from "@/lib/pipeline";
import { Callout, fmtMoney } from "@/components/ui";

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

/*
  Colour discipline on this board: a pen belongs to the COLUMN, never to the
  card. A card only earns colour when something is wrong with it.

  Each column publishes its pen and its confidence as custom properties, and
  the .lane rules in globals.css mix every surface in the column from those
  two. So the board's chroma is the funnel's own arithmetic: nearly colourless
  at a new enquiry, saturated once a deal is settled. See globals.css.
*/
const PEN_VAR: Record<string, string> = {
  blue: "var(--color-pen-blue)",
  green: "var(--color-pen-green)",
  amber: "var(--color-pen-amber)",
  red: "var(--color-pen-red)",
  muted: "var(--color-charcoal-500)",
};

/**
 * How settled a column is, 0–1. Open columns run on win probability; won and
 * lost both run at 1, because a lost deal is every bit as resolved as a won
 * one and should read as firmly on the board.
 */
const confidence = (stage: BoardStage) =>
  stage.kind === "OPEN" ? stage.probability / 100 : 1;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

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
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [onlyStale, setOnlyStale] = useState(false);
  const [pending, start] = useTransition();

  const byStage = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) => {
      if (owner === "none" ? l.ownerId !== null : owner && l.ownerId !== owner) return false;
      if (onlyStale) {
        const stage = l.stageId ? byStage.get(l.stageId) : undefined;
        if (!stage || !staleReason(l, stage)) return false;
      }
      if (!q) return true;
      return `${l.client} ${l.reference} ${l.nextAction} ${l.ownerName ?? ""} ${l.sector}`
        .toLowerCase()
        .includes(q);
    });
  }, [leads, query, owner, onlyStale, byStage]);

  /*
    Every column summarised once, so a column can be measured against the
    board and not just against itself. `peak` is the fullest column's value —
    each head then draws its own value as a share of it, and the row of heads
    becomes the funnel, plotted from the board's own totals.
  */
  const cols = useMemo(() => stages.map((s) => summarise(s, shown)), [stages, shown]);
  const peak = Math.max(1, ...cols.map((c) => c.value));

  const filtered = shown.length !== leads.length;
  const active = useMemo(() => leads.find((l) => l.id === openId) ?? null, [leads, openId]);

  const move = (cycleId: string, stageId: string) => {
    setError(null);
    start(async () => {
      const result = await moveLead(cycleId, stageId);
      if (result && "error" in result && result.error) setError(result.error);
    });
  };

  return (
    <div className="space-y-4">
      {error && <Callout tone="danger">{error}</Callout>}

      {/* One toolbar. Everything that narrows the board lives here and nowhere else. */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-outline-variant bg-surface-container px-3 py-2.5">
        <div className="relative min-w-52 flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal-500"
            aria-hidden
          />
          <label className="sr-only" htmlFor="board-search">
            Search leads
          </label>
          <input
            id="board-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search client, reference, next action…"
            className="input input-dense pl-8"
          />
        </div>

        <label className="sr-only" htmlFor="board-owner">
          Filter by owner
        </label>
        <select
          id="board-owner"
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          className="input input-dense w-auto"
        >
          <option value="">Everyone</option>
          <option value="none">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={onlyStale}
          onClick={() => setOnlyStale((v) => !v)}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors ${
            onlyStale
              ? "border-error/30 bg-error-container text-on-error-container"
              : "border-charcoal-300 text-muted hover:bg-charcoal-50 hover:text-ink"
          }`}
        >
          <Filter size={14} aria-hidden />
          Needs chasing
        </button>

        {filtered && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setOwner("");
              setOnlyStale(false);
            }}
            className="stamp inline-flex min-h-9 items-center gap-1 px-1.5 hover:text-ink"
          >
            <X size={13} aria-hidden />
            {shown.length} of {leads.length} — clear
          </button>
        )}
      </div>

      {/*
        The rail bleeds to the page edge so a wide funnel reads as something
        you scroll through, not something clipped inside a card.
      */}
      <div className="-mx-6 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto px-6 pb-4">
        {stages.map((stage, i) => {
          const col = cols[i]!;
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
              style={
                {
                  "--pen": accent,
                  "--conf": confidence(stage),
                  "--share": col.value / peak,
                } as React.CSSProperties
              }
              className={`lane w-[21.5rem] shrink-0 snap-start ${hot ? "lane-hot" : ""}`}
            >
              {/* The gauge. Ruled in quarters; the fill stops on the stage's odds. */}
              <div
                className="lane-gauge"
                role="img"
                aria-label={`${stage.probability}% win probability`}
              >
                <i style={{ width: `${stage.kind === "OPEN" ? stage.probability : 100}%` }} />
              </div>

              {/* The detail behind each number is a tooltip, not a stack. */}
              <header
                className="lane-head"
                title={
                  stage.kind === "OPEN"
                    ? `${fmtMoney(col.weighted)} weighted at ${stage.probability}% win probability`
                    : `${stage.probability}% win probability`
                }
              >
                <span className="lane-mark" aria-hidden />
                <h2 className="min-w-0 truncate text-[0.8125rem] font-semibold tracking-tight">
                  {stage.name}
                </h2>
                <span
                  className={`num shrink-0 text-xs tabular-nums ${
                    col.overLimit ? "font-semibold text-pen-red" : "text-charcoal-500"
                  }`}
                  title={
                    stage.wipLimit > 0
                      ? `${col.count} of a ${stage.wipLimit}-lead limit`
                      : `${col.count} lead${col.count === 1 ? "" : "s"}`
                  }
                >
                  {col.count}
                  {stage.wipLimit > 0 && `/${stage.wipLimit}`}
                </span>
                {col.stale > 0 && (
                  <span
                    className="lane-chase shrink-0"
                    title={`${col.stale} lead${col.stale === 1 ? "" : "s"} overdue or stalled`}
                  >
                    <Clock3 size={11} aria-hidden />
                    <span className="num">{col.stale}</span>
                  </span>
                )}
                <span className="num ml-auto shrink-0 text-[0.8125rem] font-semibold tracking-tight text-muted">
                  {fmtMoney(col.value)}
                </span>
              </header>

              <div className="lane-body flex flex-1 flex-col gap-2 overflow-y-auto p-2.5">
                {col.leads.length === 0 ? (
                  <p className="lane-slot m-0.5 flex flex-1 items-center justify-center px-3 text-center text-xs">
                    {hot ? "Drop to move here" : filtered ? "Nothing matches" : "Nothing here yet"}
                  </p>
                ) : (
                  col.leads.map((lead) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      stale={staleReason(lead, stage)}
                      canEdit={canEdit}
                      dragging={dragId === lead.id}
                      pending={pending}
                      prev={i > 0 ? stages[i - 1] : undefined}
                      next={i < stages.length - 1 ? stages[i + 1] : undefined}
                      onOpen={() => setOpenId(lead.id)}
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
                  ))
                )}
              </div>

              {stage.guidance && (
                <p className="lane-foot px-3.5 py-2.5 text-xs leading-snug text-on-surface-variant">
                  {stage.guidance}
                </p>
              )}
            </section>
          );
        })}
      </div>

      <LeadSheet
        key={active?.id ?? "none"}
        lead={active}
        stages={stages}
        users={users}
        canEdit={canEdit}
        onClose={() => setOpenId(null)}
        onMove={(stageId) => active && move(active.id, stageId)}
      />
    </div>
  );
}

function LeadCard({
  lead,
  stale,
  canEdit,
  dragging,
  pending,
  prev,
  next,
  onOpen,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  lead: LeadView;
  stale: string | null;
  canEdit: boolean;
  dragging: boolean;
  pending: boolean;
  prev?: BoardStage;
  next?: BoardStage;
  onOpen: () => void;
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
      className={`lead-card group relative ${stale ? "lead-card-stale" : ""} ${
        dragging ? "opacity-40" : ""
      } ${canEdit ? "cursor-grab active:cursor-grabbing" : ""} ${pending ? "opacity-60" : ""}`}
    >
      <div className="px-3.5 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="stamp">{lead.reference}</span>
          <span className="num text-sm font-semibold tracking-tight">
            {fmtMoney(lead.estimatedValue)}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpen}
          className="mt-0.5 block w-full truncate text-left text-[0.9375rem] font-semibold leading-snug tracking-tight hover:text-primary"
          title={lead.client}
        >
          {lead.client}
        </button>

        {lead.standards.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {lead.standards.map((s) => (
              <span key={s} className="tag bg-charcoal-100 text-on-surface-variant">
                {SCHEME_NAMES[s] ?? s}
              </span>
            ))}
          </div>
        )}

        {lead.nextAction && (
          <p className="mt-2 line-clamp-2 text-xs leading-snug text-muted">{lead.nextAction}</p>
        )}

        {stale && (
          <p className="mt-2 inline-flex items-center gap-1 rounded-xs bg-error-container px-1.5 py-0.5 text-[0.6875rem] font-semibold text-on-error-container">
            <Clock3 size={12} aria-hidden />
            {stale}
          </p>
        )}

        {lead.lostReason && (
          <p className="mt-2 border-l-2 border-outline-variant pl-2 text-xs leading-snug text-muted">
            {lead.lostReason}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-outline-variant px-3.5 py-2">
        <span
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary-container text-[0.5625rem] font-bold text-on-secondary-container"
          aria-hidden
        >
          {lead.ownerName ? initials(lead.ownerName) : "—"}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {lead.ownerName ?? "Unassigned"}
        </span>
        <span className="stamp transition-opacity group-focus-within:opacity-0 group-hover:opacity-0">
          {age === 0 ? "today" : `${age}d`}
        </span>
      </div>

      {/* Dragging is mouse-only, so every move stays reachable from the keyboard. */}
      {canEdit && (
        <div className="absolute bottom-1.5 right-2 flex items-center gap-0.5 rounded-md border border-outline-variant bg-surface-container p-0.5 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            disabled={!prev}
            onClick={() => prev && onMove(prev.id)}
            title={prev ? `Move to ${prev.name}` : "First column"}
            className="rounded-xs p-1 text-muted hover:bg-charcoal-100 hover:text-ink disabled:opacity-30"
          >
            <ChevronLeft size={14} aria-hidden />
            <span className="sr-only">Move {lead.client} to the previous column</span>
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && onMove(next.id)}
            title={next ? `Move to ${next.name}` : "Last column"}
            className="rounded-xs p-1 text-muted hover:bg-charcoal-100 hover:text-ink disabled:opacity-30"
          >
            <ChevronRight size={14} aria-hidden />
            <span className="sr-only">Move {lead.client} to the next column</span>
          </button>
          <button
            type="button"
            onClick={onOpen}
            title="Open lead"
            className="rounded-xs p-1 text-muted hover:bg-charcoal-100 hover:text-ink"
          >
            <SlidersHorizontal size={14} aria-hidden />
            <span className="sr-only">Edit {lead.client}</span>
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * Editing moved off the card and into a sheet. A 300px column is the wrong
 * place for a twelve-field form: fields fit at full size here, and the board
 * behind never reflows while you type. <dialog> gives the focus trap and the
 * Escape key for free.
 */
function LeadSheet({
  lead,
  stages,
  users,
  canEdit,
  onClose,
  onMove,
}: {
  lead: LeadView | null;
  stages: BoardStage[];
  users: { id: string; name: string }[];
  canEdit: boolean;
  onClose: () => void;
  onMove: (stageId: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (lead && !d.open) d.showModal();
    if (!lead && d.open) d.close();
  }, [lead]);

  const stage = stages.find((s) => s.id === lead?.stageId);

  return (
    <dialog ref={ref} onClose={onClose} className="sheet">
      {lead && (
        <div className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="stamp">{lead.reference}</p>
              <h2 className="mt-0.5 truncate text-xl font-semibold tracking-tight">{lead.client}</h2>
              <p className="mt-0.5 text-xs text-muted">{lead.sector || "Sector not recorded"}</p>
            </div>
            <Link
              href={`/cycles/${lead.id}`}
              className="stamp inline-flex items-center gap-1 rounded-sm px-2 py-1 hover:bg-charcoal-100 hover:text-ink"
            >
              Full record
              <ExternalLink size={12} aria-hidden />
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          {canEdit && (
            <div className="border-b border-outline-variant px-6 py-4">
              <p className="eyebrow mb-2">Column</p>
              <div className="flex flex-wrap gap-1.5">
                {stages.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onMove(s.id)}
                    aria-current={s.id === stage?.id}
                    className={`inline-flex items-center gap-1 rounded-sm border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      s.id === stage?.id
                        ? "border-primary bg-secondary-container text-on-secondary-container"
                        : "border-outline-variant text-muted hover:border-forest-300 hover:bg-forest-100 hover:text-primary"
                    }`}
                  >
                    {s.id !== stage?.id && <ArrowRight size={12} aria-hidden />}
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {canEdit ? (
              <LeadEditor lead={lead} users={users} isLost={stage?.kind === "LOST"} />
            ) : (
              <ReadOnly lead={lead} />
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

function ReadOnly({ lead }: { lead: LeadView }) {
  const rows: [string, string][] = [
    ["Owner", lead.ownerName ?? "Unassigned"],
    ["Value", fmtMoney(lead.estimatedValue)],
    ["Source", lead.source || "—"],
    ["Next action", lead.nextAction || "—"],
    ["Scope", lead.scopeStatement || "—"],
    ["Contact", [lead.contactName, lead.contactEmail].filter(Boolean).join(" · ") || "—"],
  ];
  return (
    <dl className="divide-y divide-outline-variant px-6">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[7rem_1fr] gap-3 py-3">
          <dt className="eyebrow pt-0.5">{k}</dt>
          <dd className="text-sm leading-relaxed">{v}</dd>
        </div>
      ))}
    </dl>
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
    <form action={formAction} className="space-y-5 px-6 py-5">
      <div className="grid grid-cols-2 gap-3">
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
            className="input"
          />
        </div>
        <div>
          <label className="label" htmlFor={`owner-${lead.id}`}>
            Owner
          </label>
          <select
            id={`owner-${lead.id}`}
            name="ownerId"
            defaultValue={lead.ownerId ?? ""}
            className="input"
          >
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
        <input id={`source-${lead.id}`} name="source" defaultValue={lead.source} className="input" />
      </div>

      <fieldset>
        <legend className="label">Standards of interest</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {Object.entries(SCHEME_NAMES).map(([id, name]) => (
            <label key={id} className="flex items-center gap-1.5 text-sm">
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

      <div className="grid grid-cols-[1fr_10rem] gap-3">
        <div>
          <label className="label" htmlFor={`action-${lead.id}`}>
            Next action
          </label>
          <input
            id={`action-${lead.id}`}
            name="nextAction"
            defaultValue={lead.nextAction}
            className="input"
          />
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
            className="input"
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
          className="input min-h-20"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`contact-${lead.id}`}>
            Contact
          </label>
          <input
            id={`contact-${lead.id}`}
            name="contactName"
            defaultValue={lead.contactName}
            className="input"
          />
        </div>
        <div>
          <label className="label" htmlFor={`email-${lead.id}`}>
            Email
          </label>
          <input
            id={`email-${lead.id}`}
            name="contactEmail"
            type="email"
            defaultValue={lead.contactEmail}
            className="input"
          />
        </div>
      </div>
      <input type="hidden" name="contactPhone" defaultValue={lead.contactPhone} />

      {isLost ? (
        <div>
          <label className="label" htmlFor={`lost-${lead.id}`}>
            Why it was lost
          </label>
          <textarea
            id={`lost-${lead.id}`}
            name="lostReason"
            defaultValue={lead.lostReason}
            className="input min-h-20"
            placeholder="Price, timing, competitor, scope we are not accredited for…"
          />
        </div>
      ) : (
        <input type="hidden" name="lostReason" defaultValue={lead.lostReason} />
      )}

      <div className="sticky bottom-0 -mx-6 flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save lead"}
        </button>
        {state && "error" in state && <span className="text-xs text-pen-red">{state.error}</span>}
        {state && "saved" in state && <span className="text-xs text-pen-green">Saved.</span>}
      </div>
    </form>
  );
}
