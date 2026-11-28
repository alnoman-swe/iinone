"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { sessionActor } from "@/lib/session";
import { api, send } from "@/lib/api";

/** What is left of the front door in the web app; the rest is POST /api/auth/*. */

const homeFor = (roles: string) => (roles.includes("CLIENT") ? "/portal" : "/work");

export async function logout() {
  await api("/auth/logout", { method: "POST" });
  (await cookies()).delete("session");
  redirect("/login");
}

/**
 * Signed-in people have no business on the auth screens. An email link goes
 * through /login?next=…, so a signed-in reader is sent straight on to it.
 */
export async function bounceIfSignedIn(next = "") {
  const a = await sessionActor();
  if (a) redirect(next.startsWith("/") && !next.startsWith("//") ? next : a.superAdmin ? "/platform" : homeFor(a.roles.join(",")));
}

/**
 * Development only: wipe the database back to the seed. The seed clears every
 * session too, so this lands on the login page rather than a dead cookie.
 */
export async function resetPrototype() {
  if (process.env.NODE_ENV !== "development") return { error: "Not available." };
  const res = await send("POST", "/auth/dev/reset");
  if ("error" in res) return res;
  (await cookies()).delete("session");
  redirect("/login");
}
