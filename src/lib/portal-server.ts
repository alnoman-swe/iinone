import { cache } from "react";

import { prisma } from "@/lib/db";
import { currentActor, type Actor } from "@/lib/session";
import { clientMayEditForm, isStaff, ownsCycle } from "@/lib/portal";

/**
 * The I/O half of portal authorisation. Every portal page and every portal
 * action goes through one of these before touching data. The decisions
 * themselves live in `portal.ts`, where they are unit-tested.
 */

/** Thrown rather than redirected: a refused action must not look like a route. */
const refuse = (why: string): never => {
  throw new Error(why);
};

/**
 * Server actions are invocable by action id from anywhere, so rendering a page
 * without a button is not access control. Staff-only mutations call this first.
 */
export async function requireStaff(): Promise<Actor> {
  const actor = await currentActor();
  if (!isStaff(actor.roles)) refuse("Not permitted: certification body staff only.");
  return actor;
}

/**
 * Loads a cycle only if the current actor is a client of the organisation that
 * owns it. Memoised per request: the layout and the page it wraps both need the
 * cycle, and neither should have to pass it down or query twice.
 */
export const requireClientCycle = cache(async (cycleId: string) => {
  const [actor, cycle] = await Promise.all([
    currentActor(),
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: {
        organization: { include: { sites: true } },
        forms: true,
        aprs: true,
        proposals: { orderBy: { version: "desc" } },
        auditEvents: { include: { findings: true, team: { include: { user: true } } } },
        certificate: true,
        documents: { orderBy: { createdAt: "desc" } },
      },
    }),
  ]);
  if (!ownsCycle(actor, cycle)) refuse("Not permitted.");
  return { actor, cycle };
});

/**
 * `saveForm` and `submitForm` are the one entry point staff and clients share:
 * `SchemaForm` imports them directly and the portal reuses that component. So
 * they take the wider guard — staff, or the owning client on the application
 * form alone, and only while it is still open for editing.
 */
export async function requireFormAccess(
  cycleId: string,
  templateKey: string,
  scope = "",
): Promise<Actor> {
  const actor = await currentActor();
  if (isStaff(actor.roles)) return actor;

  if (!clientMayEditForm(templateKey) || scope !== "") refuse("Not permitted.");

  const cycle = await prisma.certificationCycle.findUniqueOrThrow({
    where: { id: cycleId },
    select: { organizationId: true },
  });
  if (!ownsCycle(actor, cycle)) refuse("Not permitted.");

  const record = await prisma.formRecord.findUnique({
    where: { cycleId_templateKey_scope: { cycleId, templateKey, scope } },
    select: { submittedAt: true },
  });
  if (record?.submittedAt)
    refuse("Your application has been submitted and can no longer be edited.");

  return actor;
}
