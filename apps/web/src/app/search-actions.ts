"use server";

import { currentActor } from "@/lib/session";
import { isClient } from "@/lib/portal";
import { search } from "@/lib/search-server";
import type { Hit } from "@/lib/search";

/**
 * The palette's one action.
 *
 * Everything exported from a "use server" file is reachable by POST, so the
 * staff check belongs here rather than in the component: the palette searches
 * across every client in the register, which is precisely what a client user
 * must never be able to do.
 */
export async function lookup(query: string): Promise<Hit[]> {
  const actor = await currentActor();
  if (isClient(actor.roles)) return [];
  return search(query);
}
