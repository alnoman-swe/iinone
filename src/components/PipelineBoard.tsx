"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  ArrowDownUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  FoldHorizontal,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { moveLead, updateLead } from "@/app/actions";
import { SCHEME_NAMES } from "@/lib/domain";
import {
  ageInDays,
  board,
  dueIn,
  dwell,
  ribbon,
  sortLeads,
  staleReason,
  summarise,
  weightedValue,
  type BoardStage,
  type SortKey,
} from "@/lib/pipeline";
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
  Colour discipline: a pen belongs to the COLUMN, never to the card. Each
  column publishes its pen and its confidence as custom properties and the
  .lane / .ribbon-seg rules in globals.css derive every tint from those two.
*/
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

const confidence = (stage: BoardStage) =>
  stage.kind === "OPEN"
    ? stage.probability / 100
    : stage.kind === "LOST"
      ? 0.35
      : 1;

/** `i` staggers the ring, so the row of columns reads left to right on load. */
const penStyle = (stage: BoardStage, i?: number) =>
  ({
    "--pen": PEN_VAR[stage.pen] ?? PEN_VAR.blue,
    "--conf": confidence(stage),
    "--p": stage.probability,
    ...(i === undefined ? {} : { "--i": i }),
  }) as React.CSSProperties;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** $64K, $19.5K, $1.2M. Hand-rolled: Intl's compact notation differs between Node and browsers, which breaks hydration. */
const compact = (n: number) => {
  const abs = Math.abs(n);
  const [v, unit] =
    abs >= 1e6 ? [n / 1e6, "M"] : abs >= 1e3 ? [n / 1e3, "K"] : [n, ""];
  return `$${v.toFixed(unit ? 1 : 0).replace(/\.0$/, "")}${unit}`;
};

const shortDate = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(
    d,
  );

const SORTS: Record<SortKey, string> = {
  age: "Longest waiting",
  value: "Highest value",
  due: "Due soonest",
};

type Prefs = { folded: string[]; sort: SortKey };
const DEFAULT_PREFS: Prefs = { folded: [], sort: "age" };

/**
 * Per-person board layout: which columns are folded and the card order. Lives
 * in the browser. An external store, so the server render shows the defaults
 * and the client corrects itself in the same pass as hydration.
 */
const PREFS_KEY = "pipeline.board";
const prefListeners = new Set<() => void>();
let prefMemory: string | null = null;
const prefStore = {
  subscribe(cb: () => void) {
    prefListeners.add(cb);
    return () => prefListeners.delete(cb);
  },
  get() {
    try {
      return prefMemory ?? localStorage.getItem(PREFS_KEY) ?? "";
    } catch {
      return prefMemory ?? "";
    }
  },
  server: () => "",
  set(next: Prefs) {
    prefMemory = JSON.stringify(next);
    try {
      localStorage.setItem(PREFS_KEY, prefMemory);
    } catch {}
    prefListeners.forEach((cb) => cb());
  },
};
const parsePrefs = (raw: string): Prefs => {
  try {
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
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
  // The card lands in its new column the moment it is dropped; the server
  // catches up, or the move is rolled back with the reason on screen.
  const [shownLeads, applyMove] = useOptimistic(
    leads,
    (current, move: { id: string; stageId: string }) =>
      current.map((l) =>
        l.id === move.id
          ? { ...l, stageId: move.stageId, stageEnteredAt: new Date() }
          : l,
      ),
  );

  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("");
  const [onlyStale, setOnlyStale] = useState(false);
  const [, start] = useTransition();
  const railRef = useRef<HTMLDivElement>(null);

  // dragover fires on every frame the cursor moves: remembering the lane
  // outside React keeps a drag from re-rendering the whole board 60x a second.
  const overRef = useRef<string | null>(null);
  const hover = (id: string | null) => {
    if (overRef.current === id) return;
    overRef.current = id;
    setOverStage(id);
  };

  // A lane you cannot scroll to is a lane you cannot drop into. dragover ticks
  // as slowly as 350ms when the cursor holds still, so the nudge gets its own
  // frame loop and dragover only sets the speed.
  const edge = useRef(0);
  useEffect(() => {
    if (!dragId) return;
    let raf = 0;
    const step = () => {
      if (edge.current) railRef.current?.scrollBy(edge.current, 0);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      edge.current = 0;
    };
  }, [dragId]);

  const rawPrefs = useSyncExternalStore(
    prefStore.subscribe,
    prefStore.get,
    prefStore.server,
  );
  const prefs = useMemo(() => parsePrefs(rawPrefs), [rawPrefs]);
  const savePrefs = (patch: Partial<Prefs>) =>
    prefStore.set({ ...prefs, ...patch });
  const folded = useMemo(() => new Set(prefs.folded), [prefs.folded]);
  const toggleFold = (id: string) =>
    savePrefs({
      folded: folded.has(id)
        ? prefs.folded.filter((f) => f !== id)
        : [...prefs.folded, id],
    });

  useEffect(() => {
    if (!landedId) return;
    const t = setTimeout(() => setLandedId(null), 1200);
    return () => clearTimeout(t);
  }, [landedId]);

  const byStage = useMemo(
    () => new Map(stages.map((s) => [s.id, s])),
    [stages],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shownLeads.filter((l) => {
      if (owner === "none" ? l.ownerId !== null : owner && l.ownerId !== owner)
        return false;
      if (onlyStale) {
        const stage = l.stageId ? byStage.get(l.stageId) : undefined;
        if (!stage || !staleReason(l, stage)) return false;
      }
      if (!q) return true;
      return `${l.client} ${l.reference} ${l.nextAction} ${l.ownerName ?? ""} ${l.sector}`
        .toLowerCase()
        .includes(q);
    });
  }, [shownLeads, query, owner, onlyStale, byStage]);

  const cols = useMemo(
    () =>
      stages.map((s) => {
        const c = summarise(s, filtered);
        return { ...c, leads: sortLeads(c.leads, prefs.sort) };
      }),
    [stages, filtered, prefs.sort],
  );

  // The readout is always the whole board, whatever the filters show.
  const totals = useMemo(() => board(stages, shownLeads), [stages, shownLeads]);

  const narrowed = filtered.length !== shownLeads.length;
  const active = useMemo(
    () => leads.find((l) => l.id === openId) ?? null,
    [leads, openId],
  );

  const move = (cycleId: string, stageId: string) => {
    setError(null);
    start(async () => {
      applyMove({ id: cycleId, stageId });
      const result = await moveLead(cycleId, stageId);
      if (result && "error" in result && result.error) setError(result.error);
      else setLandedId(cycleId);
    });
  };

  const jumpTo = (stageId: string) => {
    if (folded.has(stageId)) toggleFold(stageId);
    railRef.current
      ?.querySelector(`[data-stage="${stageId}"]`)
      ?.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: "smooth",
      });
  };

  return (
    <div className="space-y-5">
      <Instruments
        totals={totals}
        chasing={onlyStale}
        onChase={() => setOnlyStale((v) => !v)}
        onJump={jumpTo}
      />

      {error && <Callout tone="danger">{error}</Callout>}

      {/* One toolbar. Everything that narrows or orders the board lives here. */}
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
          <Clock3 size={14} aria-hidden />
          Needs chasing
        </button>

        {narrowed && (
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
            {filtered.length} of {shownLeads.length}. Clear
          </button>
        )}

        <label className="sr-only" htmlFor="board-sort">
          Order cards by
        </label>
        <span className="relative ml-auto">
          <ArrowDownUp
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal-500"
            aria-hidden
          />
          <select
            id="board-sort"
            value={prefs.sort}
            onChange={(e) => savePrefs({ sort: e.target.value as SortKey })}
            className="input input-dense w-auto pl-7 text-xs font-semibold"
          >
            {Object.entries(SORTS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </span>
      </div>

      <div className="board-ground">
        <div
          ref={railRef}
          className="board-rail"
          onDragOver={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const zone = 96;
            edge.current =
              e.clientX < r.left + zone
                ? (e.clientX - r.left - zone) / 4
                : e.clientX > r.right - zone
                  ? (e.clientX - r.right + zone) / 4
                  : 0;
          }}
        >
          {stages.map((stage, i) => {
            const col = cols[i]!;
            const hot = overStage === stage.id && dragId !== null;
            const dropProps = canEdit
              ? {
                  onDragOver: (e: React.DragEvent) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    hover(stage.id);
                  },
                  onDragLeave: (e: React.DragEvent) => {
                    // dragleave bubbles up from every child, so only a move
                    // that truly leaves the lane counts as leaving it.
                    if (e.currentTarget.contains(e.relatedTarget as Node))
                      return;
                    hover(null);
                  },
                  onDrop: (e: React.DragEvent) => {
                    e.preventDefault();
                    hover(null);
                    const id = e.dataTransfer.getData("text/plain");
                    const lead = shownLeads.find((l) => l.id === id);
                    if (lead && lead.stageId !== stage.id) move(id, stage.id);
                  },
                }
              : {};

            if (folded.has(stage.id)) {
              return (
                <section
                  key={stage.id}
                  data-stage={stage.id}
                  data-kind={stage.kind}
                  style={penStyle(stage)}
                  className={`lane lane-folded ${hot ? "lane-hot" : ""}`}
                  {...dropProps}
                >
                  <button
                    type="button"
                    onClick={() => toggleFold(stage.id)}
                    className="lane-spine"
                    title={`Unfold ${stage.name}`}
                  >
                    <Ring stage={stage} />
                    <h2 className="lane-name">{stage.name}</h2>
                    <span
                      className={`lane-count ${col.overLimit ? "is-over" : ""}`}
                    >
                      {col.count}
                    </span>
                  </button>
                </section>
              );
            }

            return (
              <section
                key={stage.id}
                data-stage={stage.id}
                data-kind={stage.kind}
                style={penStyle(stage, i)}
                className={`lane ${hot ? "lane-hot" : ""}`}
                {...dropProps}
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
                  <Ring stage={stage} />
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
                  {col.stale > 0 && (
                    <span
                      className="lane-chase"
                      title={`${col.stale} lead${col.stale === 1 ? "" : "s"} overdue or stalled`}
                    >
                      <Clock3 size={11} aria-hidden />
                      {col.stale}
                    </span>
                  )}
                  <span className="lane-value">{compact(col.value)}</span>
                  <button
                    type="button"
                    onClick={() => toggleFold(stage.id)}
                    className="lane-fold"
                    title={`Fold ${stage.name}`}
                  >
                    <FoldHorizontal size={14} aria-hidden />
                    <span className="sr-only">Fold {stage.name}</span>
                  </button>
                </header>

                <div className="lane-body">
                  {col.leads.length === 0 ? (
                    <p className="lane-slot">
                      {hot
                        ? `Move to ${stage.name}`
                        : narrowed
                          ? "Nothing matches"
                          : "Nothing here yet"}
                    </p>
                  ) : (
                    col.leads.map((lead) => (
                      <LeadCard
                        key={lead.id}
                        lead={lead}
                        stage={stage}
                        canEdit={canEdit}
                        dragging={dragId === lead.id}
                        landed={landedId === lead.id}
                        prev={i > 0 ? stages[i - 1] : undefined}
                        next={i < stages.length - 1 ? stages[i + 1] : undefined}
                        onOpen={() => setOpenId(lead.id)}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", lead.id);
                          e.dataTransfer.effectAllowed = "move";
                          requestAnimationFrame(() => setDragId(lead.id));
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          hover(null);
                        }}
                        onMove={(stageId) => move(lead.id, stageId)}
                      />
                    ))
                  )}
                  {hot && col.leads.length > 0 && (
                    <p className="lane-slot flex-none">Move to {stage.name}</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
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

function Instruments({
  totals,
  chasing,
  onChase,
  onJump,
}: {
  totals: ReturnType<typeof board>;
  chasing: boolean;
  onChase: () => void;
  onJump: (stageId: string) => void;
}) {
  const segs = ribbon(totals.columns);
  const closed = totals.columns.filter((c) => c.stage.kind !== "OPEN");

  return (
    <section className="panel px-5 py-4" aria-label="Pipeline readout">
      <div className="instrument-row">
        <div className="instrument instrument-lead">
          <span className="instrument-label">Weighted forecast</span>
          <span className="instrument-value">{fmtMoney(totals.forecast)}</span>
          <span className="instrument-note">
            At each column&apos;s win probability
          </span>
        </div>
        <div className="instrument">
          <span className="instrument-label">Open pipeline</span>
          <span className="instrument-value">{fmtMoney(totals.openValue)}</span>
          <span className="instrument-note">
            {totals.openCount} lead{totals.openCount === 1 ? "" : "s"}
          </span>
        </div>
        <div className="instrument">
          <span className="instrument-label">Converted</span>
          <span className="instrument-value">{fmtMoney(totals.wonValue)}</span>
          <span className="instrument-note">Last 60 days</span>
        </div>
        <button
          type="button"
          onClick={onChase}
          aria-pressed={chasing}
          className={`instrument ${totals.stale > 0 ? "instrument-alert" : ""}`}
          title={
            chasing
              ? "Show every lead"
              : "Show only the leads that need chasing"
          }
        >
          <span className="instrument-label">Needs chasing</span>
          <span className="instrument-value">{totals.stale}</span>
          <span className="instrument-note">
            {chasing ? "Showing only these" : "Overdue or stalled"}
          </span>
        </button>
      </div>

      {totals.columns.length > 0 && (
        <div className="ribbon" role="group" aria-label="Open value by column">
          {segs.map((seg) => (
            <button
              key={seg.stage.id}
              type="button"
              onClick={() => onJump(seg.stage.id)}
              style={{ ...penStyle(seg.stage), flex: `${seg.share} 1 0` }}
              className="ribbon-seg"
              title={`${seg.count} lead${seg.count === 1 ? "" : "s"} at ${seg.stage.probability}%. Go to ${seg.stage.name}`}
            >
              <span className="ribbon-name">{seg.stage.name}</span>
              <span className="ribbon-value">{compact(seg.value)}</span>
            </button>
          ))}
          {closed.length > 0 && segs.length > 0 && (
            <span className="ribbon-gap" aria-hidden />
          )}
          {closed.map((c) => (
            <button
              key={c.stage.id}
              type="button"
              data-kind={c.stage.kind}
              onClick={() => onJump(c.stage.id)}
              style={penStyle(c.stage)}
              className="ribbon-seg"
              title={`${c.count} lead${c.count === 1 ? "" : "s"}. Go to ${c.stage.name}`}
            >
              <span className="ribbon-name">{c.stage.name}</span>
              <span className="ribbon-value">{compact(c.value)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * When the next action is promised for, as the card's urgency chip. A lead a
 * column has simply been sitting on too long has no date to show, so it says
 * so rather than leaving the row empty.
 */
function DueChip({ lead, stale }: { lead: LeadView; stale: boolean }) {
  const days = dueIn(lead);
  if (days === null || !lead.nextActionAt)
    return stale ? (
      <span className="lead-chip lead-chip-due" data-tone="overdue">
        Stalled
      </span>
    ) : null;
  return (
    <span
      className="lead-chip lead-chip-due"
      data-tone={days < 0 ? "overdue" : days === 0 ? "today" : "later"}
    >
      {days < 0
        ? `${-days}d overdue`
        : days === 0
          ? "Due today"
          : days <= 7
            ? `Due in ${days}d`
            : `Due ${shortDate(lead.nextActionAt)}`}
    </span>
  );
}

/** The head's mark: the stage's win probability drawn as a ring in its pen. */
function Ring({ stage }: { stage: BoardStage }) {
  return (
    <span
      className="lane-ring"
      role="img"
      aria-label={`${stage.probability}% win probability`}
      title={`${stage.probability}% win probability`}
    />
  );
}

/**
 * A card says five things, in the order you read it: how urgent, what kind of
 * work, who it is, what happens next, and how long it has been sitting.
 * Everything else waits in the sheet.
 */
function LeadCard({
  lead,
  stage,
  canEdit,
  dragging,
  landed,
  prev,
  next,
  onOpen,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  lead: LeadView;
  stage: BoardStage;
  canEdit: boolean;
  dragging: boolean;
  landed: boolean;
  prev?: BoardStage;
  next?: BoardStage;
  onOpen: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onMove: (stageId: string) => void;
}) {
  const age = ageInDays(lead.stageEnteredAt);
  const stale = staleReason(lead, stage);
  const pace = dwell(lead, stage);

  return (
    <article
      draggable={canEdit}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={[
        "lead-card group",
        stale ? "lead-card-stale" : "",
        stage.kind === "LOST" ? "lead-card-lost" : "",
        dragging ? "lead-card-ghost" : "",
        landed ? "lead-card-landed" : "",
        canEdit ? "cursor-grab active:cursor-grabbing" : "",
      ].join(" ")}
    >
      <div className="lead-body">
        <div className="lead-chips">
          <DueChip lead={lead} stale={Boolean(stale)} />
          {lead.sector && (
            <span className="lead-chip lead-chip-sector" title={lead.sector}>
              {lead.sector}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpen}
          className="lead-name"
          title={`${lead.reference}. ${lead.client}`}
        >
          {lead.client}
        </button>

        {stage.kind === "WON" ? (
          <p className="lead-note" data-tone="won">
            <Check size={13} strokeWidth={2.5} aria-hidden />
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

        {pace !== null && (
          <div className="lead-gauge" data-tone={stale ? "overdue" : undefined}>
            <p>
              <span>{stale ? "Needs chasing" : "Time in column"}</span>
              <span>{Math.round(pace * 100)}%</span>
            </p>
            <i aria-hidden>
              <b style={{ width: `${Math.max(4, pace * 100)}%` }} />
            </i>
          </div>
        )}
      </div>

      <div className="lead-foot">
        <span className="lead-avatar" aria-hidden>
          {lead.ownerName ? initials(lead.ownerName) : "\u2013"}
        </span>
        <span className="lead-owner">{lead.ownerName ?? "Unassigned"}</span>
        <span className="lead-value">{fmtMoney(lead.estimatedValue)}</span>
        <span
          className="lead-age"
          title={stale ?? `${age} day${age === 1 ? "" : "s"} in this column`}
        >
          {age === 0 ? "Today" : `${age}d`}
        </span>
      </div>

      {/* Dragging is mouse-only, so every move stays reachable from the keyboard. */}
      {canEdit && (
        <div className="lead-actions">
          <button
            type="button"
            disabled={!prev}
            onClick={() => prev && onMove(prev.id)}
            title={prev ? `Move to ${prev.name}` : "First column"}
          >
            <ChevronLeft size={14} aria-hidden />
            <span className="sr-only">
              Move {lead.client} to the previous column
            </span>
          </button>
          <button
            type="button"
            disabled={!next}
            onClick={() => next && onMove(next.id)}
            title={next ? `Move to ${next.name}` : "Last column"}
          >
            <ChevronRight size={14} aria-hidden />
            <span className="sr-only">
              Move {lead.client} to the next column
            </span>
          </button>
          <button type="button" onClick={onOpen} title="Open lead">
            <SlidersHorizontal size={14} aria-hidden />
            <span className="sr-only">Edit {lead.client}</span>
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

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (lead && !d.open) d.showModal();
    if (!lead && d.open) d.close();
  }, [lead]);

  const current = stages.findIndex((s) => s.id === lead?.stageId);
  const stage = current >= 0 ? stages[current] : undefined;

  return (
    <dialog ref={ref} onClose={onClose} className="sheet" aria-labelledby="lead-sheet-title">
      {lead && (
        <div className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="stamp font-mono">{lead.reference}</p>
              <h2 id="lead-sheet-title" className="mt-0.5 truncate text-xl font-semibold tracking-tight">
                {lead.client}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                {lead.sector || "Sector not recorded"}
              </p>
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

          <div className="border-b border-outline-variant px-6 py-4">
            {/* The funnel, lit as far as this lead has come. Each bar moves the lead. */}
            <div className="step-rail" role="group" aria-label="Column">
              {stages.map((s, i) => {
                const isCurrent = s.id === stage?.id;
                const El = canEdit && !isCurrent ? "button" : "div";
                return (
                  <El
                    key={s.id}
                    {...(El === "button"
                      ? {
                          type: "button",
                          onClick: () => onMove(s.id),
                          title: `Move to ${s.name}`,
                        }
                      : {})}
                    className="step"
                    style={penStyle(s)}
                    data-reached={i <= current}
                    aria-current={isCurrent || undefined}
                  >
                    <span className="step-bar" />
                    <span className="step-name">{s.name}</span>
                  </El>
                );
              })}
            </div>

            <dl className="facts mt-5">
              <div>
                <dt className="instrument-label">Value</dt>
                <dd className="fact-value">{fmtMoney(lead.estimatedValue)}</dd>
              </div>
              <div>
                <dt className="instrument-label">Weighted</dt>
                <dd className="fact-value">
                  {stage ? fmtMoney(weightedValue(lead, stage)) : "–"}
                </dd>
              </div>
              <div>
                <dt className="instrument-label">In column</dt>
                <dd className="fact-value">
                  {ageInDays(lead.stageEnteredAt)}d
                </dd>
              </div>
              <div>
                <dt className="instrument-label">Next action</dt>
                <dd className="fact-value">
                  {lead.nextActionAt ? shortDate(lead.nextActionAt) : "Not set"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {canEdit ? (
              <LeadEditor
                lead={lead}
                users={users}
                isLost={stage?.kind === "LOST"}
              />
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
    ["Source", lead.source || "–"],
    ["Next action", lead.nextAction || "–"],
    ["Scope", lead.scopeStatement || "–"],
    [
      "Contact",
      [lead.contactName, lead.contactEmail].filter(Boolean).join(", ") || "–",
    ],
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
  const [state, formAction, pending] = useActionState(
    updateLead.bind(null, lead.id),
    null,
  );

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
        <input
          id={`source-${lead.id}`}
          name="source"
          defaultValue={lead.source}
          className="input"
        />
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
            defaultValue={
              lead.nextActionAt
                ? lead.nextActionAt.toISOString().slice(0, 10)
                : ""
            }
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
      <input
        type="hidden"
        name="contactPhone"
        defaultValue={lead.contactPhone}
      />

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
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving" : "Save lead"}
        </button>
        {state && "error" in state && (
          <span role="alert" className="text-xs text-pen-red">{state.error}</span>
        )}
        {state && "saved" in state && (
          <span role="status" className="text-xs text-pen-green">Saved.</span>
        )}
      </div>
    </form>
  );
}
