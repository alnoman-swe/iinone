/**
 * What is coming for a client, and when to tell them.
 *
 * Pure, like `dunning.ts`: the sweep that sends holds no state of its own.
 * Which notices have gone is recorded in the AuditReminder table, whose unique
 * (cycleId, step) means a sweep run twice cannot write to a client twice.
 */

import { AUDIT_TYPES } from "./domain.ts";
import { addMonths, programme, type DueStatus } from "./schedule.ts";

const DAY = 86_400_000;

export type NoticeKey = "M6" | "M3" | "M1" | "W1";

export type NoticeStep = {
  key: NoticeKey;
  /** How far ahead, in words, for the email and the portal. */
  lead: string;
  /** When this notice falls due, given the date the audit is due by. */
  at: (due: Date) => Date;
};

export const NOTICE_STEPS: NoticeStep[] = [
  { key: "M6", lead: "six months", at: (d) => addMonths(d, -6) },
  { key: "M3", lead: "three months", at: (d) => addMonths(d, -3) },
  { key: "M1", lead: "one month", at: (d) => addMonths(d, -1) },
  { key: "W1", lead: "one week", at: (d) => new Date(d.getTime() - 7 * DAY) },
];

/** One logged day of a visit. */
export type VisitDay = { date: Date; days: number; site?: { name: string } | null };

/** A visit, as these rules read it. Structurally a Prisma AuditEvent with its days. */
export type Visit = {
  id: string;
  type: string;
  status: string;
  mandays: number;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualEnd: Date | null;
  days?: VisitDay[];
};

export type Upcoming = {
  /** Stable while the dates stand, e.g. SURVEILLANCE_1@2027-03-01. */
  key: string;
  type: string;
  label: string;
  /** The date the audit must be complete by. Null for a one-off visit with no programme date. */
  dueDate: Date | null;
  rule: string;
  status: DueStatus | "BOOKED";
  /** The visit booked against it, if there is one yet. */
  visit: Visit | null;
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Total mandays and the calendar window they fall in. Days need not be consecutive. */
export function daySpan(days: VisitDay[]) {
  if (days.length === 0) return null;
  const sorted = [...days].sort((a, b) => a.date.getTime() - b.date.getTime());
  const first = sorted[0].date;
  const last = sorted[sorted.length - 1].date;
  return {
    total: sorted.reduce((n, d) => n + d.days, 0),
    first,
    last,
    calendarDays: Math.round((last.getTime() - first.getTime()) / DAY) + 1,
    sorted,
  };
}

/**
 * Everything ahead on one certification cycle, soonest first: the derived
 * surveillance and recertification programme (once certified) and any visit
 * already booked. A booked visit is paired with the programme item of its own
 * type, so the client sees one line with both "due by" and "booked for".
 */
export function whatsComing(
  cycle: { decisionDate: Date | null; auditEvents: Visit[] },
  now: Date = new Date(),
): Upcoming[] {
  const open = cycle.auditEvents.filter((v) => v.status !== "COMPLETE");
  const used = new Set<string>();
  const take = (type: string) => {
    const v = open.find((x) => x.type === type && !used.has(x.id)) ?? null;
    if (v) used.add(v.id);
    return v;
  };

  const out: Upcoming[] = [];

  if (cycle.decisionDate) {
    const decided = cycle.decisionDate;
    const stage2 = cycle.auditEvents.find((a) => a.type === "STAGE2");
    const completed = cycle.auditEvents
      .filter((a) => a.type === "SURVEILLANCE" && a.actualEnd)
      .map((a) => a.actualEnd!);
    const recertDone = cycle.auditEvents.some(
      (a) => a.type === "RECERTIFICATION" && a.actualEnd && a.actualEnd > decided,
    );
    let surveillance = completed.length;

    for (const item of programme(decided, { anchor: stage2?.actualEnd ?? undefined, completed, now })) {
      if (item.type === "RECERTIFICATION" && recertDone) continue;
      const tag = item.type === "SURVEILLANCE" ? `SURVEILLANCE_${++surveillance}` : item.type;
      const visit = item.type === "EXPIRY" ? null : take(item.type);
      out.push({
        key: `${tag}@${isoDay(item.dueDate)}`,
        type: item.type,
        label: item.label,
        dueDate: item.dueDate,
        rule: item.rule,
        status: item.status,
        visit,
      });
    }
  }

  // Visits outside the programme: Stage 1, Stage 2, special visits, or a
  // surveillance booked before the certificate exists to anchor it.
  for (const v of open) {
    if (used.has(v.id)) continue;
    out.push({
      key: `VISIT_${v.id}`,
      type: v.type,
      label: `${AUDIT_TYPES[v.type as keyof typeof AUDIT_TYPES] ?? v.type} audit`,
      dueDate: null,
      rule: "",
      status: "BOOKED",
      visit: v,
    });
  }

  const when = (u: Upcoming) => (u.visit?.plannedStart ?? u.dueDate)?.getTime() ?? Infinity;
  return out.sort((a, b) => when(a) - when(b));
}

/**
 * The one advance notice owed on this cycle now, or null.
 *
 * Per item, only the latest notice that has come due is considered, and only
 * if it has not gone: a cycle nobody swept for four months gets the one-month
 * notice, not the six- and three-month ones in a row. Across items, the
 * soonest wins, so a client hears about one thing per sweep. Nothing is sent
 * once the due date has passed — an overdue audit is a staff problem, not a
 * reminder.
 */
export function dueNotice(
  items: Upcoming[],
  sent: string[],
  now: Date = new Date(),
): { item: Upcoming; step: NoticeStep; key: string } | null {
  for (const item of items) {
    if (!item.dueDate || item.dueDate <= now) continue;
    if (item.type !== "SURVEILLANCE" && item.type !== "RECERTIFICATION") continue;
    const step = [...NOTICE_STEPS].reverse().find((s) => s.at(item.dueDate!) <= now);
    if (!step) continue;
    const key = `${item.key}:${step.key}`;
    if (!sent.includes(key)) return { item, step, key };
  }
  return null;
}
