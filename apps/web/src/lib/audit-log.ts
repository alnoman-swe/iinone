import { prisma } from "./db.ts";
import { currentActor } from "./session.ts";

/**
 * One row per thing that happened, attributed to whoever was acting.
 *
 * `cycleId` is null for changes that belong to no single cycle — the fee book,
 * a duration table sign-off, a change of roles. Those still have to be
 * recorded: ISO 17021-1 wants to know who changed the rules, not only who
 * applied them.
 *
 * Lives outside `actions.ts` because everything a `"use server"` file exports
 * is reachable by POST, and this is a helper, not an action.
 */
export async function log(
  cycleId: string | null,
  action: string,
  fromState = "",
  toState = "",
  detail = "",
) {
  const actor = await currentActor();
  await prisma.auditLog.create({
    data: { cycleId, actorId: actor.id, action, fromState, toState, detail },
  });
}
