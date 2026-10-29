import { cache } from "react";

import { api, type Data } from "@/lib/api";
import { currentActor, type Actor } from "@/lib/session";
import { isStaff } from "@iinone/core/portal";
import type { PortalService } from "api/portal/portal.service";

/**
 * Server actions are invocable by action id from anywhere, so rendering a page
 * without a button is not access control. The API refuses on its side too;
 * this keeps a staff-only action from even making the call.
 */
export async function requireStaff(): Promise<Actor> {
  const actor = await currentActor();
  if (!isStaff(actor.roles)) throw new Error("Not permitted: certification body staff only.");
  return actor;
}

/**
 * The cycle, only if the signed-in client's organisation owns it (the API
 * refuses otherwise, and the page turns that into a 404). Memoised per
 * request: the layout and the page it wraps both need it.
 */
export const requireClientCycle = cache(async (cycleId: string) => {
  const [actor, cycle] = await Promise.all([
    currentActor(),
    api<Data<PortalService["cycle"]>>(`/portal/cycles/${cycleId}`),
  ]);
  return { actor, cycle };
});
