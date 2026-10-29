import { revalidatePath } from "next/cache";

import { portalPaths, registerPaths } from "@iinone/core/routes";

/**
 * One cycle, two surfaces.
 *
 * Staff and the client read the same records through different routes, so any
 * write has to invalidate both. Revalidating only the surface that made the
 * write is how a client answers a non-conformity and the register goes on
 * showing it as open — or an administrator issues an invoice the client's
 * portal never lists.
 *
 * Every mutating action routes through here rather than listing paths itself,
 * so a new route is added in one place.
 */
export function refreshCycle(cycleId: string) {
  for (const path of registerPaths(cycleId)) revalidatePath(path, "layout");
  for (const path of portalPaths(cycleId)) revalidatePath(path, "layout");
}

/**
 * Sites and contact details hang off the organisation, not one cycle, but they
 * feed the manday calculation on every cycle the organisation holds — so each
 * of those cycles goes stale when they change.
 */
export function refreshOrganizationCycles(cycleIds: string[]) {
  for (const id of cycleIds) refreshCycle(id);
  revalidatePath("/portal");
}
