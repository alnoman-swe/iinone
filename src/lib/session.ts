import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { parseRoles, type Role } from "@/lib/domain";

export type Actor = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  /** Set for CLIENT users. Every portal query is scoped to it. */
  organizationId: string | null;
  /** IANA zone this person reads times in. Blank inherits the body's. */
  timeZone: string;
  /** When this person last opened the activity feed. Unread is derived from it. */
  activitySeenAt: Date | null;
};

/**
 * The prototype has no authentication. Identity comes from a cookie set by the
 * header switcher, so the impartiality rules can be demonstrated by changing
 * who you are. Replace this one function to add real auth.
 */
export async function currentActor(): Promise<Actor> {
  const id = (await cookies()).get("actor")?.value;
  const user =
    (id ? await prisma.user.findUnique({ where: { id } }) : null) ??
    (await prisma.user.findFirstOrThrow({ orderBy: { email: "asc" } }));

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    roles: parseRoles(user.roles),
    organizationId: user.organizationId,
    timeZone: user.timeZone,
    activitySeenAt: user.activitySeenAt,
  };
}

export const listActors = () => prisma.user.findMany({ orderBy: { name: "asc" } });
