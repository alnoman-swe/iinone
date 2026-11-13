import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@iinone/core/domain";

export type Actor = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  /** The certification body this person belongs to. Every query is scoped to it. */
  bodyId: string;
  /** Set for CLIENT users. Every portal query is scoped to it. */
  organizationId: string | null;
  /** IANA zone this person reads times in. Blank inherits the body's. */
  timeZone: string;
  /** The zone this person reads clock times in, resolved: their own, else the body's. Pass to fmtDateTime/fmtTime. */
  zone: string;
  /** The office's zone. "Today" for every calendar date is todayIn(bodyZone). */
  bodyZone: string;
  /** When this person last opened the activity feed. Unread is derived from it. */
  activitySeenAt: Date | null;
  /** A platform operator. Opens /platform, which sees every body. */
  superAdmin: boolean;
};

/** The signed-in person, or null, as the API sees the session cookie. Memoised per request. */
export const sessionActor = cache(async (): Promise<Actor | null> => {
  const cookie = (await cookies()).toString();
  if (!cookie.includes("session=")) return null;
  const res = await fetch(`${process.env.API_URL}/api/auth/me`, { headers: { cookie }, cache: "no-store" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /auth/me → ${res.status}`);
  const a = (await res.json()) as Omit<Actor, "activitySeenAt"> & { activitySeenAt: string | null };
  return { ...a, activitySeenAt: a.activitySeenAt ? new Date(a.activitySeenAt) : null };
});

/** Every screen and action behind the front door starts here. */
export async function currentActor(): Promise<Actor> {
  const actor = await sessionActor();
  if (!actor) redirect("/login");
  return actor;
}
