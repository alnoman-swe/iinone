/**
 * What needs doing, and by whom.
 *
 * The register lists files; this decides which of them are waiting on the
 * person reading the screen. The important half is not new logic: `offers()` in
 * workflow.ts already computes, for every cycle, every transition and the exact
 * reason each one is refused. Triage is that same function read as a queue, so
 * the work list cannot drift out of step with the gates it is reporting on.
 *
 * Pure and Prisma-free. `worklist-server.ts` is the half that queries.
 */

import { offers, type Actor, type WorkflowCycle } from "./workflow.ts";
import type { Role } from "./domain.ts";

const DAY = 86_400_000;

/** A cycle, plus the labelling a queue row needs to be readable. */
export type WorkCycle = WorkflowCycle & {
  id: string;
  reference: string;
  clientName: string;
  updatedAt: Date;
  /** The next programme date of a certified cycle (`nextDue`). Left out, nothing is due. */
  due?: { type: string; dueDate: Date; daysRemaining: number } | null;
};

/**
 * How far ahead a certified client's next audit becomes work. Opening it is
 * always *allowed*; it is only worth a row on somebody's desk once it is near.
 */
export const OPEN_AHEAD_DAYS = 90;

/** Opening surveillance or recertification is work only when the programme says it is coming. */
const comingDue = (cycle: WorkCycle, to: string) => {
  if (cycle.state !== "CERTIFIED") return true;
  const due = cycle.due;
  if (!due || due.daysRemaining > OPEN_AHEAD_DAYS) return false;
  // Past the recertification date the next item is the expiry itself: still recertification's job.
  return to === (due.type === "EXPIRY" ? "RECERTIFICATION" : due.type);
};

/** A move this actor can make right now. */
export type Actionable = {
  cycleId: string;
  reference: string;
  clientName: string;
  state: string;
  action: string;
  to: string;
  /** Days since the cycle last moved — how long it has been sitting on you. */
  waiting: number;
  /** The programme date this move answers to, for a certified client's next audit. */
  due?: Date;
};

/** A cycle nobody can move until something is put right. */
export type Blocker = {
  cycleId: string;
  reference: string;
  clientName: string;
  state: string;
  reasons: string[];
  waiting: number;
};

export const daysSince = (d: Date, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY));

/**
 * A refusal naming a missing role is somebody else's queue, not an impediment.
 * `offers()` phrases exactly those one way, so matching the prefix is enough —
 * every other refusal is a guard explaining what is actually wrong.
 */
const isRoleRefusal = (reason: string) => reason.startsWith("Requires the ");

/**
 * Split a set of cycles into what this actor can move and what nobody can.
 *
 * Destructive transitions are excluded throughout. "Mark lost" and "Refuse
 * certification" are offered on almost every cycle and are never work waiting
 * to be done; leaving them in would put a task against every open lead.
 */
export function triage(
  cycles: WorkCycle[],
  actor: Actor,
  now = new Date(),
): { actionable: Actionable[]; blocked: Blocker[] } {
  const actionable: Actionable[] = [];
  const blocked: Blocker[] = [];

  for (const cycle of cycles) {
    const constructive = offers({ cycle, actor }).filter(
      (o) => !o.transition.destructive && comingDue(cycle, o.transition.to),
    );
    if (constructive.length === 0) continue;

    const waiting = daysSince(cycle.updatedAt, now);
    const label = {
      cycleId: cycle.id,
      reference: cycle.reference,
      clientName: cycle.clientName,
      state: cycle.state,
      waiting,
    };

    const open = constructive.filter((o) => o.blockedBy === null);
    for (const o of open)
      actionable.push({
        ...label,
        action: o.transition.action,
        to: o.transition.to,
        ...(cycle.state === "CERTIFIED" && cycle.due ? { due: cycle.due.dueDate } : {}),
      });

    if (open.length === 0) {
      const reasons = [
        ...new Set(constructive.map((o) => o.blockedBy!).filter((r) => !isRoleRefusal(r))),
      ];
      if (reasons.length > 0) blocked.push({ ...label, reasons });
    }
  }

  // Longest-waiting first. A queue's job is to surface what is going stale.
  actionable.sort((a, b) => b.waiting - a.waiting);
  blocked.sort((a, b) => b.waiting - a.waiting);
  return { actionable, blocked };
}

/*
  ============================================================================
  Tasks
  ============================================================================
  Not everything waiting on somebody is a lifecycle transition. An unapproved
  APR, an invoice past its due date, an appointment nobody has confirmed and a
  finding awaiting verification are all work, and none of them move `state`.
  They are built in worklist-server.ts and filtered here.
*/

export type TaskKind =
  | "REVIEW"
  | "APR"
  | "FINDING"
  | "INVOICE"
  | "APPOINTMENT"
  | "PROPOSAL"
  | "LEAD";

export type Task = {
  id: string;
  kind: TaskKind;
  title: string;
  detail: string;
  href: string;
  /** Who this is work for. A task nobody's roles match is nobody's job. */
  roles: Role[];
  due: Date | null;
  /** Days until due; negative once past it. Null when there is no date. */
  dueIn: number | null;
};

export const dueIn = (due: Date | null, now: Date) =>
  due === null ? null : Math.ceil((due.getTime() - now.getTime()) / DAY);

/** The actor's own tasks, soonest deadline first, undated last. */
export function forRoles(tasks: Task[], roles: Role[]): Task[] {
  return tasks
    .filter((t) => t.roles.some((r) => roles.includes(r)))
    .sort((a, b) => (a.dueIn ?? Number.MAX_SAFE_INTEGER) - (b.dueIn ?? Number.MAX_SAFE_INTEGER));
}

/*
  ============================================================================
  This week
  ============================================================================
*/

export type Diaried = {
  id: string;
  kind: "APPOINTMENT" | "AUDIT" | "DUE";
  title: string;
  detail: string;
  href: string;
  at: Date;
};

/** Everything dated inside the window, in order. */
export function within(items: Diaried[], now: Date, days = 7): Diaried[] {
  const end = now.getTime() + days * DAY;
  return items
    .filter((i) => i.at.getTime() >= now.getTime() && i.at.getTime() <= end)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
