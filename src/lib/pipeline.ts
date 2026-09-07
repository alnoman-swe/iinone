/**
 * Sales pipeline arithmetic. Pure, so the board can be trusted without opening
 * a browser. The columns themselves are user data — nothing here assumes a
 * particular funnel, only that stages are ordered and carry a probability.
 */

export const STAGE_KINDS = {
  OPEN: "Still working it",
  WON: "Won — converts to an application",
  LOST: "Lost",
} as const;

export type StageKind = keyof typeof STAGE_KINDS;

export type BoardStage = {
  id: string;
  name: string;
  order: number;
  probability: number;
  pen: string;
  kind: string;
  mapsToState: string;
  wipLimit: number;
  staleAfter: number;
  /** Shown at the foot of the column so a team agrees what belongs in it. */
  guidance?: string;
};

export type BoardLead = {
  id: string;
  stageId: string | null;
  stageEnteredAt: Date | null;
  estimatedValue: number;
  nextActionAt: Date | null;
};

const DAY = 86_400_000;

/** Won and lost cards drop off the board once they stop being news. */
export const CLOSED_VISIBLE_DAYS = 60;

export const ageInDays = (from: Date | null, now = new Date()) =>
  from ? Math.floor((now.getTime() - from.getTime()) / DAY) : 0;

/** Money still expected from this lead, discounted by how likely it is. */
export const weightedValue = (lead: BoardLead, stage: BoardStage) =>
  Math.round(lead.estimatedValue * (stage.probability / 100));

/**
 * A lead is stale when it has sat in a column past its stage's limit, or when
 * the next action it promised has come and gone.
 */
export function staleReason(
  lead: BoardLead,
  stage: BoardStage,
  now = new Date(),
): string | null {
  if (stage.kind !== "OPEN") return null;

  if (lead.nextActionAt && lead.nextActionAt.getTime() < now.getTime()) {
    const days = ageInDays(lead.nextActionAt, now);
    return `Next action ${days === 0 ? "due today" : `${days} days overdue`}`;
  }

  if (stage.staleAfter > 0) {
    const age = ageInDays(lead.stageEnteredAt, now);
    if (age > stage.staleAfter) return `${age} days in this column`;
  }

  return null;
}

export type ColumnSummary<T extends BoardLead = BoardLead> = {
  stage: BoardStage;
  leads: T[];
  count: number;
  value: number;
  weighted: number;
  overLimit: boolean;
  stale: number;
};

export function summarise<T extends BoardLead>(
  stage: BoardStage,
  leads: T[],
  now = new Date(),
): ColumnSummary<T> {
  const mine = leads.filter((l) => l.stageId === stage.id);
  return {
    stage,
    leads: mine,
    count: mine.length,
    value: mine.reduce((n, l) => n + l.estimatedValue, 0),
    weighted: mine.reduce((n, l) => n + weightedValue(l, stage), 0),
    overLimit: stage.wipLimit > 0 && mine.length > stage.wipLimit,
    stale: mine.filter((l) => staleReason(l, stage, now) !== null).length,
  };
}

export function board(stages: BoardStage[], leads: BoardLead[], now = new Date()) {
  const columns = [...stages]
    .sort((a, b) => a.order - b.order)
    .map((s) => summarise(s, leads, now));

  const open = columns.filter((c) => c.stage.kind === "OPEN");
  const won = columns.filter((c) => c.stage.kind === "WON");

  return {
    columns,
    /** Open value only — won money is revenue, not pipeline. */
    openValue: open.reduce((n, c) => n + c.value, 0),
    forecast: open.reduce((n, c) => n + c.weighted, 0),
    openCount: open.reduce((n, c) => n + c.count, 0),
    wonValue: won.reduce((n, c) => n + c.value, 0),
    wonCount: won.reduce((n, c) => n + c.count, 0),
    stale: columns.reduce((n, c) => n + c.stale, 0),
  };
}

/** Keeps the board from silting up with last year's closed deals. */
export function visibleOnBoard(lead: BoardLead, stage: BoardStage, now = new Date()) {
  if (stage.kind === "OPEN") return true;
  return ageInDays(lead.stageEnteredAt, now) <= CLOSED_VISIBLE_DAYS;
}

/** Seed only. Once seeded, columns are edited in the app. */
export const DEFAULT_STAGES = [
  {
    name: "New enquiry",
    order: 1,
    probability: 10,
    pen: "teal",
    kind: "OPEN",
    staleAfter: 7,
    guidance: "Acknowledge within one working day.",
  },
  {
    name: "Contacted",
    order: 2,
    probability: 25,
    pen: "blue",
    kind: "OPEN",
    staleAfter: 14,
    guidance: "Scope, standards and rough size established.",
  },
  {
    name: "Qualified",
    order: 3,
    probability: 45,
    pen: "indigo",
    kind: "OPEN",
    wipLimit: 12,
    staleAfter: 21,
    guidance: "IINONE is accredited for the scope and has competent auditors available.",
  },
  {
    name: "Quote discussed",
    order: 4,
    probability: 70,
    pen: "amber",
    kind: "OPEN",
    staleAfter: 30,
    guidance: "Indicative fee shared. The formal proposal still needs an approved audit programme.",
  },
  {
    name: "Converted",
    order: 5,
    probability: 100,
    pen: "green",
    kind: "WON",
    mapsToState: "APPLICATION",
    guidance: "Client is completing the application. The cycle now runs on the certification lifecycle.",
  },
  {
    name: "Lost",
    order: 6,
    probability: 0,
    pen: "red",
    kind: "LOST",
    mapsToState: "REFUSED",
    guidance: "Record why. Lost reasons are the only honest input to pricing.",
  },
];

export type SortKey = "age" | "value" | "due";

/** Column order. Age keeps the longest-waiting lead on top; due puts undated leads last. */
export function sortLeads<T extends BoardLead>(leads: T[], key: SortKey): T[] {
  const at = (d: Date | null, missing: number) => (d ? d.getTime() : missing);
  return [...leads].sort((a, b) =>
    key === "value"
      ? b.estimatedValue - a.estimatedValue
      : key === "due"
        ? at(a.nextActionAt, Infinity) - at(b.nextActionAt, Infinity)
        : at(a.stageEnteredAt, 0) - at(b.stageEnteredAt, 0),
  );
}

/** How far through its column's patience a lead is, 0–1. Null where the column has no limit. */
export const dwell = (lead: BoardLead, stage: BoardStage, now = new Date()) =>
  stage.kind === "OPEN" && stage.staleAfter > 0
    ? Math.min(1, ageInDays(lead.stageEnteredAt, now) / stage.staleAfter)
    : null;

/** Whole days until the next action. Negative is overdue; null when nothing is promised. */
export const dueIn = (lead: BoardLead, now = new Date()) =>
  lead.nextActionAt ? -ageInDays(lead.nextActionAt, now) : null;

/**
 * The funnel ribbon: each open column drawn as a share of open value, floored
 * so a thin column still has room for its name. Shares sum to 1.
 */
export function ribbon<T extends BoardLead>(columns: ColumnSummary<T>[], floor = 0.12) {
  const open = columns.filter((c) => c.stage.kind === "OPEN");
  const total = open.reduce((n, c) => n + c.value, 0);
  const raw = open.map((c) => Math.max(floor, total ? c.value / total : 1 / open.length));
  const sum = raw.reduce((a, b) => a + b, 0);
  return open.map((c, i) => ({ ...c, share: raw[i]! / sum }));
}
