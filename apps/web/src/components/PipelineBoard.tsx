"use client";

import Link from "next/link";
import {
  createContext,
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  ArrowSquareOut,
  ArrowsDownUp,
  CaretLeft,
  CaretRight,
  Check,
  MagnifyingGlass,
  X,
} from "@/components/icons";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview";
import { preserveOffsetOnSource } from "@atlaskit/pragmatic-drag-and-drop/element/preserve-offset-on-source";
import { autoScrollForElements } from "@atlaskit/pragmatic-drag-and-drop-auto-scroll/element";
import { announce } from "@atlaskit/pragmatic-drag-and-drop-live-region";
import { moveLead, updateLead } from "@/app/actions";
import { SCHEME_NAMES } from "@iinone/core/domain";
import {
  ageInDays,
  board,
  dueIn,
  sortLeads,
  staleReason,
  summarise,
  weightedValue,
  type BoardStage,
  type SortKey,
} from "@iinone/core/pipeline";
import { fmtMoney, Spinner } from "@/components/ui";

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

/* A pen belongs to the column. It is spent on one rule under the head and on the drop outline. */
const PEN_VAR: Record<string, string> = {
  teal: "var(--color-pen-teal)",
  blue: "var(--color-pen-blue)",
  indigo: "var(--color-pen-indigo)",
  violet: "var(--color-pen-violet)",
  green: "var(--color-pen-green)",
  amber: "var(--color-pen-amber)",
  red: "var(--color-pen-red)",
  muted: "var(--color-charcoal-500)",
};

/**
 * Marks a drag as one of ours, so the monitor ignores anything else on the
 * page. A namespaced string rather than a symbol: Pragmatic types the drag
 * payload as Record<string, unknown>, so a symbol cannot index it.
 */
const LEAD_DRAG = "iinone:lead";

/** `i` staggers the column's arrival, so the board reads left to right on load. */
const penStyle = (stage: BoardStage, i?: number) =>
  ({
    "--pen": PEN_VAR[stage.pen] ?? PEN_VAR.blue,
    ...(i === undefined ? {} : { "--i": i }),
  }) as React.CSSProperties;

/** $64K, $19.5K, $1.2M. Hand-rolled: Intl's compact notation differs between Node and browsers, which breaks hydration. */
const compact = (n: number) => {
  const abs = Math.abs(n);
  const [v, unit] =
    abs >= 1e6 ? [n / 1e6, "M"] : abs >= 1e3 ? [n / 1e3, "K"] : [n, ""];
  return `$${v.toFixed(unit ? 1 : 0).replace(/\.0$/, "")}${unit}`;
};

/** nextActionAt is a calendar date (UTC midnight): read in UTC so it is the same day on server and browser. */
const shortDate = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);

/**
 * The office's calendar date, from the server. Due and overdue are decided
 * against it, never the browser's clock or zone, so server and client agree.
 */
const Today = createContext(new Date(0));

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

const SORTS: Record<SortKey, string> = {
  age: "Longest waiting",
  value: "Highest value",
  due: "Due soonest",
};

export function PipelineBoard({
  stages,
  leads,
  users,
  canEdit,
  todayKey,
  actions,
}: {
  stages: BoardStage[];
  leads: LeadView[];
  users: { id: string; name: string }[];
  canEdit: boolean;
  /** `YYYY-MM-DD`, the office's date: todayIn(actor.bodyZone). */
  todayKey: string;
  /** The commands that change the board's shape: edit columns, add a lead. */
  actions?: React.ReactNode;
}) {
  // The card lands in its new column the moment it is dropped; the server
  // catches up, or the move is rolled back with the reason on screen.
  const [shownLeads, applyMove] = useOptimistic(
    leads,
    (current, move: { id: string; stageId: string }) =>
      current.map((l) =>
        l.id === move.id ? { ...l, stageId: move.stageId, stageEnteredAt: new Date() } : l,
      ),
  );

  const [openId, setOpenId] = useState<string | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [sort, setSort] = useState<SortKey>("age");
  const [onlyStale, setOnlyStale] = useState(false);
  const [, start] = useTransition();
  const railRef = useRef<HTMLDivElement>(null);

  const byStage = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);
  const today = useMemo(() => new Date(`${todayKey}T00:00:00Z`), [todayKey]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shownLeads.filter((l) => {
      if (owner === "none" ? l.ownerId !== null : owner && l.ownerId !== owner) return false;
      if (onlyStale) {
        const stage = l.stageId ? byStage.get(l.stageId) : undefined;
        if (!stage || !staleReason(l, stage, today)) return false;
      }
      if (!q) return true;
      return `${l.client} ${l.reference} ${l.nextAction} ${l.ownerName ?? ""} ${l.sector}`
        .toLowerCase()
        .includes(q);
    });
  }, [shownLeads, query, owner, onlyStale, byStage, today]);

  const cols = useMemo(
    () =>
      stages.map((s) => {
        const c = summarise(s, filtered, today);
        return { ...c, leads: sortLeads(c.leads, sort) };
      }),
    [stages, filtered, sort, today],
  );

  // The readout is always the whole board, whatever the filters show.
  const totals = useMemo(() => board(stages, shownLeads, today), [stages, shownLeads, today]);

  const narrowed = filtered.length !== shownLeads.length;
  const active = useMemo(
    () => shownLeads.find((l) => l.id === openId) ?? null,
    [shownLeads, openId],
  );

  const move = useCallback(
    (cycleId: string, stageId: string) => {
      setError(null);
      start(async () => {
        applyMove({ id: cycleId, stageId });
        const result = await moveLead(cycleId, stageId);
        if (result && "error" in result && result.error) setError(result.error);
        else setLandedId(cycleId);
      });
    },
    [applyMove, start],
  );

  /* The landing ring is a one-shot: clear the flag so a re-render cannot replay it. */
  useEffect(() => {
    if (!landedId) return;
    const t = setTimeout(() => setLandedId(null), 1000);
    return () => clearTimeout(t);
  }, [landedId]);

  /*
    One monitor for the whole board, rather than a handler per column. It is
    also the only place a drop turns into a move, so the optimistic path and
    the keyboard buttons below share exactly one code path.
  */
  useEffect(() => {
    if (!canEdit) return;
    return monitorForElements({
      canMonitor: ({ source }) => source.data[LEAD_DRAG] === true,
      onDrop({ source, location }) {
        const target = location.current.dropTargets[0];
        if (!target) return;
        const stageId = target.data.stageId as string;
        if (source.data.fromStage === stageId) return;
        move(source.data.leadId as string, stageId);
        announce(
          `Moved ${source.data.leadName} to ${byStage.get(stageId)?.name ?? "another column"}.`,
        );
      },
    });
  }, [canEdit, move, byStage]);

  /* A lane you cannot scroll to is a lane you cannot drop into. */
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    return autoScrollForElements({
      element: el,
      canScroll: ({ source }) => source.data[LEAD_DRAG] === true,
    });
  }, []);

  return (
    <Today.Provider value={today}>
    <div className="board">
      <header className="flex flex-none flex-col gap-x-6 gap-y-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <h1 className="page-title">Sales pipeline</h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            <span className="font-semibold text-ink tabular-nums">{fmtMoney(totals.forecast)}</span> forecast from{" "}
            <span className="tabular-nums">{fmtMoney(totals.openValue)}</span> open
          </p>
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </header>

      <div className="board-tools">
        <div className="relative min-w-44 flex-1 sm:max-w-72">
          <MagnifyingGlass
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
            placeholder="Search leads"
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

        <label className="sr-only" htmlFor="board-sort">
          Order cards by
        </label>
        <span className="relative">
          <ArrowsDownUp
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal-500"
            aria-hidden
          />
          <select
            id="board-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="input input-dense w-auto pl-7 text-xs font-semibold"
          >
            {Object.entries(SORTS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </span>

        <button
          type="button"
          aria-pressed={onlyStale}
          onClick={() => setOnlyStale((v) => !v)}
          className={`board-tool ${totals.stale > 0 ? "is-alert" : ""}`}
          title={onlyStale ? "Show every lead" : "Show only the leads that are overdue or stalled"}
        >
          {totals.stale} to chase
        </button>

        {narrowed && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setOwner("");
              setOnlyStale(false);
            }}
            className="board-tool"
          >
            <X size={13} aria-hidden />
            Clear ({filtered.length} of {shownLeads.length})
          </button>
        )}
      </div>

      <div ref={railRef} className="board-rail">
        {stages.map((stage, i) => (
          <Lane
            key={stage.id}
            stage={stage}
            index={i}
            col={cols[i]!}
            canEdit={canEdit}
            narrowed={narrowed}
            landedId={landedId}
            prev={i > 0 ? stages[i - 1] : undefined}
            next={i < stages.length - 1 ? stages[i + 1] : undefined}
            onOpen={setOpenId}
            onMove={move}
          />
        ))}
      </div>

      {error && (
        <p role="alert" className="board-toast">
          {error}
        </p>
      )}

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
    </Today.Provider>
  );
}

/**
 * A column. Owns its own drop target, so aiming a card at it re-renders one
 * column rather than the whole board.
 */
function Lane({
  stage,
  index,
  col,
  canEdit,
  narrowed,
  landedId,
  prev,
  next,
  onOpen,
  onMove,
}: {
  stage: BoardStage;
  index: number;
  col: ReturnType<typeof summarise<LeadView>>;
  canEdit: boolean;
  narrowed: boolean;
  landedId: string | null;
  prev?: BoardStage;
  next?: BoardStage;
  onOpen: (id: string) => void;
  onMove: (leadId: string, stageId: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [hot, setHot] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !canEdit) return;
    return dropTargetForElements({
      element: el,
      getData: () => ({ stageId: stage.id }),
      canDrop: ({ source }) =>
        source.data[LEAD_DRAG] === true && source.data.fromStage !== stage.id,
      onDragEnter: () => setHot(true),
      onDragLeave: () => setHot(false),
      onDrop: () => setHot(false),
    });
  }, [stage.id, canEdit]);

  return (
    <section
      ref={ref}
      data-stage={stage.id}
      data-kind={stage.kind}
      style={penStyle(stage, index)}
      className={`lane ${hot ? "lane-hot" : ""}`}
    >
      <header
        className="lane-head"
        title={[
          stage.kind === "OPEN"
            ? `${stage.probability}% win probability, ${compact(col.weighted)} weighted`
            : null,
          stage.guidance || null,
        ]
          .filter(Boolean)
          .join(". ")}
      >
        <h2 className="lane-name">{stage.name}</h2>
        <span
          className={`lane-count ${col.overLimit ? "is-over" : ""}`}
          title={
            stage.wipLimit > 0
              ? `${col.count} of a ${stage.wipLimit}-lead limit`
              : `${col.count} lead${col.count === 1 ? "" : "s"}`
          }
        >
          {col.count}
          {stage.wipLimit > 0 && `/${stage.wipLimit}`}
        </span>
        <span className="lane-value">{compact(col.value)}</span>
      </header>

      <div className="lane-body">
        {col.leads.length === 0 ? (
          hot ? (
            <p className="lane-slot">Move to {stage.name}</p>
          ) : (
            <div className="lane-empty">
              <span aria-hidden className="lane-empty-ring" />
              <p>{narrowed ? "Nothing matches" : "No leads"}</p>
              {canEdit && !narrowed && <p className="text-[0.6875rem] text-charcoal-500">Drag a card here</p>}
            </div>
          )
        ) : (
          col.leads.map((lead) => (
            <LeadCard
              key={lead.id}
              lead={lead}
              stage={stage}
              canEdit={canEdit}
              landed={landedId === lead.id}
              prev={prev}
              next={next}
              onOpen={() => onOpen(lead.id)}
              onMove={(stageId) => onMove(lead.id, stageId)}
            />
          ))
        )}
        {hot && col.leads.length > 0 && <p className="lane-slot flex-none">Move to {stage.name}</p>}
      </div>
    </section>
  );
}

/** The card's first line: what is late, what is due, or how long it has sat. Words, in one colour when it matters. */
function When({ lead, stage }: { lead: LeadView; stage: BoardStage }) {
  const today = useContext(Today);
  const stale = staleReason(lead, stage, today);
  if (stale)
    return (
      <p className="lead-when" data-tone="overdue">
        {stale}
      </p>
    );
  const days = dueIn(lead, today);
  if (days !== null && lead.nextActionAt && stage.kind === "OPEN")
    return (
      <p className="lead-when" data-tone={days === 0 ? "today" : undefined}>
        {days === 0
          ? "Due today"
          : days <= 7
            ? `Due in ${days}d`
            : `Due ${shortDate(lead.nextActionAt)}`}
      </p>
    );
  const age = ageInDays(lead.stageEnteredAt, today);
  return <p className="lead-when">{age === 0 ? "Arrived today" : `${age}d in column`}</p>;
}

/**
 * A card says five things in words: when, who, what happens next, whose it
 * is, and what it is worth. Everything else waits in the sheet, one click away.
 */
function LeadCard({
  lead,
  stage,
  canEdit,
  landed,
  prev,
  next,
  onOpen,
  onMove,
}: {
  lead: LeadView;
  stage: BoardStage;
  canEdit: boolean;
  landed: boolean;
  prev?: BoardStage;
  next?: BoardStage;
  onOpen: () => void;
  onMove: (stageId: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !canEdit) return;
    return draggable({
      element: el,
      getInitialData: () => ({
        [LEAD_DRAG]: true,
        leadId: lead.id,
        leadName: lead.client,
        fromStage: stage.id,
      }),
      /*
        The browser's own drag image is a washed-out screenshot that ignores
        where you grabbed the card. This renders a real one at the real grab
        offset, which is the single thing that most makes a board feel solid.
      */
      onGenerateDragPreview({ nativeSetDragImage, location, source }) {
        setCustomNativeDragPreview({
          nativeSetDragImage,
          getOffset: preserveOffsetOnSource({
            element: source.element,
            input: location.current.input,
          }),
          render({ container }) {
            const clone = source.element.cloneNode(true) as HTMLElement;
            clone.style.width = `${source.element.offsetWidth}px`;
            // The preview renders outside the .lane that publishes --pen.
            clone.style.setProperty("--pen", PEN_VAR[stage.pen] ?? PEN_VAR.blue);
            clone.classList.add("lead-card-preview");
            container.appendChild(clone);
          },
        });
      },
      onDragStart: () => setDragging(true),
      onDrop: () => setDragging(false),
    });
  }, [lead.id, lead.client, stage, canEdit]);

  return (
    <article
      ref={ref}
      onClick={onOpen}
      className={[
        "lead-card",
        stage.kind === "LOST" ? "lead-card-lost" : "",
        dragging ? "lead-card-ghost" : "",
        landed ? "lead-card-landed" : "",
        canEdit ? "cursor-grab active:cursor-grabbing" : "",
      ].join(" ")}
    >
      <div className="lead-body">
        <When lead={lead} stage={stage} />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="lead-name"
          title={`${lead.reference}. ${lead.client}`}
        >
          {lead.client}
        </button>

        {stage.kind === "WON" ? (
          <p className="lead-note" data-tone="won">
            <Check size={13} aria-hidden />
            Application underway
          </p>
        ) : stage.kind === "LOST" ? (
          <p className="lead-note" title={lead.lostReason}>
            {lead.lostReason || "No reason recorded yet"}
          </p>
        ) : (
          <p className="lead-note" title={lead.nextAction}>
            {lead.nextAction || "Next action not written down"}
          </p>
        )}
      </div>

      {lead.standards.length > 0 && (
        <div className="lead-chips">
          {lead.standards.slice(0, 3).map((id) => (
            <span key={id} className="lead-chip">
              {SCHEME_NAMES[id as keyof typeof SCHEME_NAMES] ?? id}
            </span>
          ))}
          {lead.standards.length > 3 && <span className="lead-chip">+{lead.standards.length - 3}</span>}
        </div>
      )}

      <div className="lead-foot">
        <span className={`lead-avatar ${lead.ownerName ? "" : "is-empty"}`} aria-hidden>
          {lead.ownerName ? initials(lead.ownerName) : "?"}
        </span>
        <span className="lead-owner">{lead.ownerName ?? "Unassigned"}</span>
        <span className="lead-value">{compact(lead.estimatedValue)}</span>
      </div>

      {/* Dragging is a pointer gesture, so every move stays reachable from the keyboard. */}
      {canEdit && (
        <div className="lead-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            disabled={!prev}
            onClick={() => prev && onMove(prev.id)}
            title={prev ? `Move to ${prev.name}` : "First column"}
          >
            <CaretLeft size={14} aria-hidden />
            <span className="sr-only">Move {lead.client} to the previous column</span>
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && onMove(next.id)}
            title={next ? `Move to ${next.name}` : "Last column"}
          >
            <CaretRight size={14} aria-hidden />
            <span className="sr-only">Move {lead.client} to the next column</span>
          </button>
        </div>
      )}
    </article>
  );
}

/**
 * Editing lives in a sheet beside the board: fields fit at full size and the
 * board never reflows while you type. <dialog> gives the focus trap and the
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
  const today = useContext(Today);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (lead && !d.open) d.showModal();
    if (!lead && d.open) d.close();
  }, [lead]);

  const stage = stages.find((s) => s.id === lead?.stageId);

  return (
    <dialog ref={ref} onClose={onClose} className="sheet" aria-labelledby="lead-sheet-title">
      {lead && (
        <div className="flex h-full flex-col">
          <header className="border-b border-outline-variant px-6 pt-5 pb-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-muted">{lead.reference}</p>
                <h2 id="lead-sheet-title" className="mt-1 truncate font-display text-xl font-semibold tracking-tight">
                  {lead.client}
                </h2>
                <p className="mt-0.5 text-xs text-muted">{lead.sector || "Sector not recorded"}</p>
              </div>
              <Link
                href={`/cycles/${lead.id}`}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-charcoal-100 hover:text-ink"
              >
                Full record
                <ArrowSquareOut size={12} aria-hidden />
              </Link>
              <button type="button" onClick={onClose} className="rounded-md p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink">
                <X size={18} aria-hidden />
                <span className="sr-only">Close</span>
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-4 gap-3 rounded-xl bg-surface-container-low px-4 py-3">
              {[
                ["Value", compact(lead.estimatedValue)],
                ["Weighted", stage ? compact(weightedValue(lead, stage)) : "–"],
                ["In column", `${ageInDays(lead.stageEnteredAt, today)}d`],
                ["Next action", lead.nextActionAt ? shortDate(lead.nextActionAt) : "Not set"],
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="truncate text-[0.6875rem] text-muted">{k}</dt>
                  <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </header>

          <div className="border-b border-outline-variant px-6 py-4">
            <p id="lead-stage-label" className="label">
              Column
            </p>
            <div role="group" aria-labelledby="lead-stage-label" className="stage-steps">
              {stages.map((s, i) => {
                const here = s.id === stage?.id;
                const passed = !here && stage && s.kind === "OPEN" && stage.kind !== "LOST" && s.order < stage.order;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={here}
                    disabled={!canEdit && !here}
                    onClick={() => !here && canEdit && onMove(s.id)}
                    style={penStyle(s, i)}
                    className={`stage-step ${passed ? "is-passed" : ""}`}
                  >
                    {passed && <Check size={12} aria-hidden />}
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>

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
    ["Sector", lead.sector || "–"],
    ["Source", lead.source || "–"],
    ["Next action", lead.nextAction || "–"],
    ["Scope", lead.scopeStatement || "–"],
    ["Contact", [lead.contactName, lead.contactEmail].filter(Boolean).join(", ") || "–"],
  ];
  return (
    <dl className="divide-y divide-outline-variant px-6">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[7rem_1fr] gap-3 py-3">
          <dt className="instrument-label pt-0.5">{k}</dt>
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
        <div className="flex flex-wrap gap-2">
          {Object.entries(SCHEME_NAMES).map(([id, name]) => (
            <label key={id} className="std-toggle">
              <input type="checkbox" name="standards" value={id} defaultChecked={lead.standards.includes(id)} className="sr-only" />
              <Check size={12} aria-hidden className="std-tick" />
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
            placeholder="Price, timing, competitor, scope we are not accredited for"
          />
        </div>
      ) : (
        <input type="hidden" name="lostReason" defaultValue={lead.lostReason} />
      )}

      <div className="sticky bottom-0 -mx-6 flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {pending ? "Saving" : "Save lead"}
        </button>
        {state && "error" in state && (
          <span role="alert" className="text-xs text-pen-red">
            {state.error}
          </span>
        )}
        {state && "saved" in state && (
          <span role="status" className="text-xs text-pen-green">
            Saved.
          </span>
        )}
      </div>
    </form>
  );
}
