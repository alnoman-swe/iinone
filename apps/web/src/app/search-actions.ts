"use server";

import { currentActor } from "@/lib/session";
import { api } from "@/lib/api";
import { isClient } from "@iinone/core/portal";
import type { Hit } from "@iinone/core/search";

/**
 * The palette's one action. The API refuses clients outright; checking here
 * too saves a round trip for a palette a client never sees anyway.
 */
export async function lookup(query: string): Promise<Hit[]> {
  const actor = await currentActor();
  if (isClient(actor.roles) || query.trim().length < 2) return [];
  return api<Hit[]>(`/search?q=${encodeURIComponent(query)}`);
}
