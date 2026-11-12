"use server";

import { revalidatePath } from "next/cache";
import { send } from "@/lib/api";

/**
 * The platform console's writes. The API refuses anyone who is not an
 * operator, so these hold no authorisation of their own.
 */

export type Result = { error?: string; url?: string; done?: string } | null;

const refresh = () => revalidatePath("/platform", "layout");

export async function suspendBody(_: Result, fd: FormData): Promise<Result> {
  const r = await send("POST", `/platform/bodies/${fd.get("id")}/suspend`, { reason: String(fd.get("reason") ?? "") });
  if ("error" in r) return { error: r.error };
  refresh();
  return { done: "Suspended. Everyone in this body has been signed out." };
}

export async function reactivateBody(fd: FormData) {
  const r = await send("POST", `/platform/bodies/${fd.get("id")}/reactivate`);
  if ("error" in r) return { error: r.error };
  refresh();
}

export async function resetUser(_: Result, fd: FormData): Promise<Result> {
  const r = await send<{ url: string }>("POST", `/platform/users/${fd.get("id")}/reset`);
  if ("error" in r) return { error: r.error };
  refresh();
  return { url: r.data.url };
}

export async function signOutUser(_: Result, fd: FormData): Promise<Result> {
  const r = await send<{ count: number }>("POST", `/platform/users/${fd.get("id")}/sign-out`);
  if ("error" in r) return { error: r.error };
  refresh();
  const n = r.data.count;
  return { done: n ? `Ended ${n} session${n === 1 ? "" : "s"}.` : "No live sessions." };
}
