"use server";

import { execFileSync } from "node:child_process";
import { redirect } from "next/navigation";

import { prisma, rawPrisma, withBody } from "@/lib/db";
import { endSession, sessionActor, startSession } from "@/lib/session";
import { hashPassword, hashToken, isLive, MIN_PASSWORD, verifyPassword } from "@/lib/auth";
import { sendAuthLink } from "@/lib/auth-server";
import { bootstrapBody } from "@/lib/bootstrap-server";
import { ROLES } from "@/lib/domain";
import type { ActionResult } from "@/lib/action-result";

/**
 * The front door: accounts, sessions and single-use links.
 *
 * Everything here runs before there is a tenant, so it reads through
 * `rawPrisma` and looks people up by the one globally unique thing they have —
 * their email. The moment a body is known, work moves inside `withBody`.
 */

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const STAFF_ROLES = Object.keys(ROLES)
  .filter((r) => r !== "CLIENT")
  .join(",");

const homeFor = (roles: string) => (roles.includes("CLIENT") ? "/portal" : "/work");

export async function logout() {
  await endSession();
  redirect("/login");
}

/** Signed-in people have no business on the auth screens. */
export async function bounceIfSignedIn() {
  const a = await sessionActor();
  if (a) redirect(homeFor(a.roles.join(",")));
}

export async function signup(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const bodyName = str(fd, "bodyName");
  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  const password = String(fd.get("password") ?? "");
  const slug = slugify(str(fd, "slug") || bodyName);

  if (!bodyName || !name || !email.includes("@"))
    return { error: "The certification body's name, your name and an email address are required." };
  if (!slug) return { error: "Choose a web address using letters and numbers." };
  if (password.length < MIN_PASSWORD) return { error: `Use a password of at least ${MIN_PASSWORD} characters.` };
  if (await rawPrisma.user.findUnique({ where: { email } }))
    return { error: "That email already has an account. Sign in instead." };
  if (await rawPrisma.certificationBody.findUnique({ where: { slug } }))
    return { error: "That web address is taken. Choose another." };

  const body = await rawPrisma.certificationBody.create({
    data: {
      slug,
      tradingName: bodyName,
      legalName: bodyName,
      country: str(fd, "country"),
      baseCurrency: str(fd, "currency") || "USD",
    },
  });
  // The founder wears every hat until they invite colleagues.
  const user = await rawPrisma.user.create({
    data: { bodyId: body.id, name, email, roles: STAFF_ROLES, passwordHash: await hashPassword(password) },
  });
  await bootstrapBody(body.id);
  await withBody(body.id, () =>
    prisma.auditLog.create({ data: { actorId: user.id, action: "Certification body created", detail: bodyName } }),
  );

  await startSession(user.id);
  redirect("/work");
}

export async function login(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const email = str(fd, "email").toLowerCase();
  const user = await rawPrisma.user.findUnique({ where: { email } });
  // One message for both failures: which half was wrong is not the caller's business.
  if (!user || !(await verifyPassword(String(fd.get("password") ?? ""), user.passwordHash)))
    return { error: "Email or password is incorrect." };

  await startSession(user.id);
  const next = str(fd, "next");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : homeFor(user.roles));
}

export async function forgot(_prev: unknown, fd: FormData): Promise<ActionResult> {
  const user = await rawPrisma.user.findUnique({ where: { email: str(fd, "email").toLowerCase() } });
  if (user) await sendAuthLink(user.id, "RESET", user.bodyId);
  // Identical either way: the form must not reveal which addresses have accounts.
  return { ok: true };
}

export async function setPassword(token: string, _prev: unknown, fd: FormData): Promise<ActionResult> {
  const row = await rawPrisma.authToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!row || !isLive(row))
    return { error: "This link has expired or was already used. Ask for a new one." };

  const password = String(fd.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Use a password of at least ${MIN_PASSWORD} characters.` };

  const passwordHash = await hashPassword(password);
  await rawPrisma.$transaction([
    rawPrisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
    rawPrisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
    // A new password signs every other device out.
    rawPrisma.session.deleteMany({ where: { userId: row.userId } }),
  ]);

  await startSession(row.userId);
  redirect(homeFor(row.user.roles));
}

/**
 * Development only: sign in as any person without a password. Refused flat
 * outside `next dev`, so the buttons cannot exist in a build.
 */
export async function devLogin(userId: string) {
  if (process.env.NODE_ENV !== "development") throw new Error("Not available.");
  const user = await rawPrisma.user.findUniqueOrThrow({ where: { id: userId } });
  await startSession(user.id);
  redirect(homeFor(user.roles));
}

/**
 * Development only: wipe the database back to the seed. The seed clears every
 * session too, so this lands on the login page rather than a dead cookie.
 */
export async function resetPrototype() {
  if (process.env.NODE_ENV !== "development") throw new Error("Not available.");
  execFileSync("npm", ["run", "seed"], { cwd: process.cwd(), stdio: "ignore" });
  redirect("/login");
}
