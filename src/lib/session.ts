import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { rawPrisma } from "@/lib/db";
import { parseRoles, type Role } from "@/lib/domain";
import { hashToken, mintToken, tokenExpiry } from "@/lib/auth";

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
  /** When this person last opened the activity feed. Unread is derived from it. */
  activitySeenAt: Date | null;
};

const COOKIE = "session";

/** The signed-in person, or null. Memoised per request. */
export const sessionActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await rawPrisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!s || s.expiresAt < new Date()) return null;
  const u = s.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    roles: parseRoles(u.roles),
    bodyId: u.bodyId,
    organizationId: u.organizationId,
    timeZone: u.timeZone,
    activitySeenAt: u.activitySeenAt,
  };
});

/** Every screen and action behind the front door starts here. */
export async function currentActor(): Promise<Actor> {
  const actor = await sessionActor();
  if (!actor) redirect("/login");
  return actor;
}

export async function startSession(userId: string) {
  const { token, hash } = mintToken();
  const expires = tokenExpiry("SESSION");
  await rawPrisma.session.create({ data: { tokenHash: hash, userId, expiresAt: expires } });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    expires,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await rawPrisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.delete(COOKIE);
}
