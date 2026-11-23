import type { Role } from "./domain.ts";
import { addMonths } from "./schedule.ts";

/**
 * Competence management (ISO 17021-1 §7.1, §7.2, Annex A; IAF MD 2 for code
 * allocation). Who may audit or review what, and whether the evidence behind
 * it is still current. Pure: the API feeds it rows, the screens print verdicts.
 */

/** IAF ID 1 / EA scopes. A client sits in one or more; an auditor is allocated codes per standard. */
export const IAF_CODES: Record<number, string> = {
  1: "Agriculture, forestry and fishing",
  2: "Mining and quarrying",
  3: "Food products, beverages and tobacco",
  4: "Textiles and textile products",
  5: "Leather and leather products",
  6: "Wood and wood products",
  7: "Pulp, paper and paper products",
  8: "Publishing companies",
  9: "Printing companies",
  10: "Coke and refined petroleum products",
  11: "Nuclear fuel",
  12: "Chemicals, chemical products and fibres",
  13: "Pharmaceuticals",
  14: "Rubber and plastic products",
  15: "Non-metallic mineral products",
  16: "Concrete, cement, lime, plaster etc.",
  17: "Basic metals and fabricated metal products",
  18: "Machinery and equipment",
  19: "Electrical and optical equipment",
  20: "Shipbuilding",
  21: "Aerospace",
  22: "Other transport equipment",
  23: "Manufacturing not elsewhere classified",
  24: "Recycling",
  25: "Electricity supply",
  26: "Gas supply",
  27: "Water supply",
  28: "Construction",
  29: "Wholesale and retail trade, repairs",
  30: "Hotels and restaurants",
  31: "Transport, storage and communication",
  32: "Financial intermediation, real estate, renting",
  33: "Information technology",
  34: "Engineering services",
  35: "Other services",
  36: "Public administration",
  37: "Education",
  38: "Health and social work",
  39: "Other social services",
};

export const iafLabel = (code: number) => `IAF ${code}${IAF_CODES[code] ? ` · ${IAF_CODES[code]}` : ""}`;

/** "3, 22,x,99" → [3, 22]. Unknown codes are dropped, duplicates collapsed, order kept ascending. */
export const parseIafCodes = (s: string | null | undefined): number[] =>
  [...new Set(String(s ?? "").split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n in IAF_CODES))].sort((a, b) => a - b);

/** What an allocation authorises. Annex A splits auditing from reviewing reports and deciding. */
export const FUNCTIONS = {
  AUDIT: "Audit",
  REVIEW: "Technical review and decision",
} as const;
export type Fn = keyof typeof FUNCTIONS;

export const RECORD_KINDS = {
  INDUCTION: "Induction",
  TRAINING: "Training",
  WITNESS: "Witness assessment",
  EVALUATION: "Performance evaluation",
} as const;
export type RecordKind = keyof typeof RECORD_KINDS;

export const WITNESS_OUTCOMES = {
  SATISFACTORY: "Satisfactory",
  IMPROVE: "Satisfactory with actions",
  UNSATISFACTORY: "Unsatisfactory",
} as const;

export const RATINGS: Record<number, string> = {
  1: "Unsatisfactory",
  2: "Needs improvement",
  3: "Meets expectations",
  4: "Exceeds expectations",
  5: "Outstanding",
};

/** The roles whose competence the body must evidence. Sales and admin need none. */
export const ASSESSED_ROLES: Role[] = ["AUDITOR", "TECHNICAL_REVIEWER", "DECISION_MAKER"];
export const isAssessed = (roles: Role[]) => roles.some((r) => ASSESSED_ROLES.includes(r));

export type Allocation = {
  scheme: string;
  iafCode: number;
  function: string;
  expiresAt: Date | null;
  withdrawnAt: Date | null;
};

export const isLive = (a: Pick<Allocation, "expiresAt" | "withdrawnAt">, now = new Date()) =>
  !a.withdrawnAt && (!a.expiresAt || a.expiresAt.getTime() > now.getTime());

/** Whether these allocations let a person perform `fn` for `scheme` in `code`. */
export const holds = (allocs: Allocation[], scheme: string, code: number, fn: Fn, now = new Date()) =>
  allocs.some((a) => a.scheme === scheme && a.iafCode === code && a.function === fn && isLive(a, now));

/**
 * Every standard × client code pair that `allocs` do not cover for `fn`.
 * Empty when the client has no codes recorded: nothing to check against.
 */
export function uncovered(schemes: string[], codes: number[], allocs: Allocation[], fn: Fn, now = new Date()) {
  const gaps: { scheme: string; iafCode: number }[] = [];
  for (const scheme of schemes) for (const iafCode of codes) if (!holds(allocs, scheme, iafCode, fn, now)) gaps.push({ scheme, iafCode });
  return gaps;
}

/** Team roles whose allocations count toward the team's sector competence. Observers bring none. */
export const COVERING_ROLES = ["TEAM_LEADER", "AUDITOR", "TECHNICAL_EXPERT"];

export type CompetenceRecordLike = {
  kind: string;
  date: Date;
  expiresAt: Date | null;
  outcome: string;
  title: string;
};

export type Flag = { level: "red" | "amber"; text: string };

export type Intervals = { witnessMonths: number; evaluationMonths: number };

const DAY = 86_400_000;
const SOON_DAYS = 60;

const latest = (rs: CompetenceRecordLike[]) => rs.reduce<CompetenceRecordLike | null>((m, r) => (!m || r.date > m.date ? r : m), null);

/**
 * What is missing or lapsing in one person's competence file. Ordered worst
 * first; empty means the file is in order. Only assessed roles get flags.
 */
export function competenceFlags(
  person: { roles: Role[]; records: CompetenceRecordLike[]; allocations: Allocation[] },
  intervals: Intervals,
  now = new Date(),
): Flag[] {
  if (!isAssessed(person.roles)) return [];
  const flags: Flag[] = [];
  const of = (k: RecordKind) => person.records.filter((r) => r.kind === k);
  const soon = (d: Date) => d.getTime() - now.getTime() <= SOON_DAYS * DAY;

  if (of("INDUCTION").length === 0) flags.push({ level: "red", text: "Induction not recorded" });

  if (person.roles.includes("AUDITOR")) {
    const passed = of("WITNESS").filter((r) => r.outcome !== "UNSATISFACTORY");
    const last = latest(passed);
    if (!last) flags.push({ level: "red", text: "Never witnessed" });
    else {
      const due = addMonths(last.date, intervals.witnessMonths);
      if (due <= now) flags.push({ level: "red", text: `Witness overdue since ${due.toISOString().slice(0, 10)}` });
      else if (soon(due)) flags.push({ level: "amber", text: `Witness due ${due.toISOString().slice(0, 10)}` });
    }
  }

  const evaluation = latest(of("EVALUATION"));
  if (!evaluation) flags.push({ level: "amber", text: "No performance evaluation yet" });
  else {
    const due = addMonths(evaluation.date, intervals.evaluationMonths);
    if (due <= now) flags.push({ level: "red", text: `Evaluation overdue since ${due.toISOString().slice(0, 10)}` });
    else if (soon(due)) flags.push({ level: "amber", text: `Evaluation due ${due.toISOString().slice(0, 10)}` });
  }

  for (const r of person.records) {
    if (!r.expiresAt) continue;
    // A renewal is a newer record of the same title; the lapsed one no longer counts against them.
    const renewed = person.records.some((o) => o !== r && o.title === r.title && o.kind === r.kind && o.date > r.date);
    if (renewed) continue;
    if (r.expiresAt <= now) flags.push({ level: "red", text: `${r.title} expired` });
    else if (soon(r.expiresAt)) flags.push({ level: "amber", text: `${r.title} expires ${r.expiresAt.toISOString().slice(0, 10)}` });
  }

  const live = person.allocations.filter((a) => isLive(a, now));
  if (person.roles.includes("AUDITOR") && !live.some((a) => a.function === "AUDIT"))
    flags.push({ level: "amber", text: "No IAF codes allocated for auditing" });
  if ((person.roles.includes("TECHNICAL_REVIEWER") || person.roles.includes("DECISION_MAKER")) && !live.some((a) => a.function === "REVIEW"))
    flags.push({ level: "amber", text: "No IAF codes allocated for review" });
  const lapsing = live.filter((a) => a.expiresAt && soon(a.expiresAt)).length;
  if (lapsing) flags.push({ level: "amber", text: `${lapsing} IAF allocation(s) expire within ${SOON_DAYS} days` });

  return flags.sort((a, b) => (a.level === b.level ? 0 : a.level === "red" ? -1 : 1));
}

/** One word for the register. */
export const standing = (flags: Flag[]) =>
  flags.some((f) => f.level === "red") ? ("ACTION" as const) : flags.length ? ("DUE" as const) : ("OK" as const);

export const STANDINGS = { OK: "In order", DUE: "Due soon", ACTION: "Action needed" } as const;
