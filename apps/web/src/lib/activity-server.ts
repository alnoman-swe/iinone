import { prisma } from "./db.ts";
import { STATES, type State } from "@iinone/core/domain";
import { isClient } from "./portal.ts";
import { unreadCount, type Entry } from "./activity.ts";
import type { Actor } from "./session.ts";

/**
 * The I/O half of the activity feed.
 *
 * Staff see the whole register's log; a client sees only rows belonging to
 * their own organisation. That scoping is the same boundary `portal.ts` draws
 * everywhere else, expressed here as a where clause.
 */

const FEED_LIMIT = 200;

const scope = (actor: Actor) =>
  isClient(actor.roles)
    ? actor.organizationId
      ? {
          OR: [
            { organizationId: actor.organizationId },
            { cycle: { organizationId: actor.organizationId } },
          ],
        }
      : // A client account with no organisation attached sees nothing, which is
        // the safe reading of a half-configured user.
        { id: "" }
    : {};

export async function feed(actor: Actor, limit = FEED_LIMIT): Promise<Entry[]> {
  const rows = await prisma.auditLog.findMany({
    where: scope(actor),
    orderBy: { at: "desc" },
    take: limit,
    include: {
      actor: { select: { name: true } },
      cycle: {
        select: { reference: true, organization: { select: { name: true } } },
      },
      organization: { select: { name: true } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    // The log stores state codes; the feed is read by people.
    fromState: STATES[r.fromState as State] ?? r.fromState,
    toState: STATES[r.toState as State] ?? r.toState,
    detail: r.detail,
    actorId: r.actorId,
    actorName: r.actor?.name ?? null,
    cycleId: r.cycleId,
    cycleReference: r.cycle?.reference ?? null,
    clientName: r.cycle?.organization.name ?? r.organization?.name ?? null,
  }));
}

/**
 * The nav badge. Counts rather than lists, so the spine costs one query and
 * never drags two hundred rows into a layout that renders on every page.
 */
export async function unreadFor(actor: Actor): Promise<number> {
  const rows = await prisma.auditLog.findMany({
    where: {
      ...scope(actor),
      actorId: { not: actor.id },
      ...(actor.activitySeenAt ? { at: { gt: actor.activitySeenAt } } : {}),
    },
    select: { id: true, at: true, actorId: true },
    take: 100,
  });

  // The where clause has already done the work; running it through the pure
  // predicate anyway keeps one definition of "unread" in the codebase.
  return unreadCount(
    rows.map((r) => ({ ...r, action: "", fromState: "", toState: "", detail: "", actorName: null, cycleId: null, cycleReference: null, clientName: null })),
    actor.activitySeenAt,
    actor.id,
  );
}
