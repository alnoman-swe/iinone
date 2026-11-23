"use server";

import { revalidatePath } from "next/cache";

import { send } from "@/lib/api";
import type { ActionResult } from "@/lib/action-result";

/**
 * Competence and payouts, posting to /api/competence and /api/payouts. The
 * rules are the API's; these translate FormData and refresh the screens.
 */

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === "" ? undefined : Number(v);
};

const done = (r: { data: unknown } | { error: string }, ...paths: string[]): ActionResult => {
  if ("error" in r) return { error: r.error };
  for (const p of paths) revalidatePath(p);
  return { ok: true };
};

const person = (userId: string) => [`/competence/${userId}`, "/competence"];

export async function grantCodes(userId: string, fd: FormData) {
  return done(
    await send("POST", `/competence/${userId}/allocations`, {
      scheme: str(fd, "scheme"),
      function: str(fd, "function"),
      iafCodes: fd.getAll("iafCodes").map(Number),
      basis: str(fd, "basis"),
      expiresAt: str(fd, "expiresAt") || undefined,
    }),
    ...person(userId),
  );
}

export async function withdrawAllocation(userId: string, id: string, fd: FormData) {
  return done(await send("POST", `/competence/allocations/${id}/withdraw`, { reason: str(fd, "reason") }), ...person(userId));
}

export async function addCompetenceRecord(userId: string, fd: FormData) {
  return done(
    await send("POST", `/competence/${userId}/records`, {
      kind: str(fd, "kind"),
      title: str(fd, "title"),
      date: str(fd, "date"),
      expiresAt: str(fd, "expiresAt") || undefined,
      provider: str(fd, "provider"),
      hours: num(fd, "hours"),
      scheme: str(fd, "scheme"),
      iafCode: num(fd, "iafCode"),
      outcome: str(fd, "outcome"),
      rating: num(fd, "rating"),
      assessorId: str(fd, "assessorId") || undefined,
      auditEventId: str(fd, "auditEventId") || undefined,
      notes: str(fd, "notes"),
    }),
    ...person(userId),
  );
}

export async function removeCompetenceRecord(userId: string, id: string) {
  return done(await send("POST", `/competence/records/${id}/remove`), ...person(userId));
}

const statement = (userId: string) => [`/payouts/${userId}`, "/payouts"];

export async function savePayRates(userId: string, _prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const r = await send("PUT", `/payouts/${userId}/rates`, {
    auditDayRate: num(fd, "auditDayRate") ?? 0,
    reviewFee: num(fd, "reviewFee") ?? 0,
    commissionPercent: num(fd, "commissionPercent") ?? 0,
  });
  if ("error" in r) return { error: r.error };
  for (const p of statement(userId)) revalidatePath(p);
  return { saved: new Date().toISOString() };
}

export async function addPayoutLine(userId: string, fd: FormData) {
  return done(
    await send("POST", `/payouts/${userId}/lines`, {
      kind: str(fd, "kind"),
      description: str(fd, "description"),
      amount: Number(str(fd, "amount")),
      currency: str(fd, "currency"),
      earnedAt: str(fd, "earnedAt") || undefined,
    }),
    ...statement(userId),
  );
}

export async function editPayoutLine(userId: string, id: string, fd: FormData) {
  return done(
    await send("PUT", `/payouts/lines/${id}`, { qty: num(fd, "qty"), rate: num(fd, "rate"), description: str(fd, "description") }),
    ...statement(userId),
  );
}

/** One line (`id`) or all of the person's lines in `from`. */
export async function advancePayouts(userId: string, from: string, to: string, fd: FormData) {
  const id = str(fd, "id");
  return done(
    await send("POST", `/payouts/${userId}/advance`, {
      from,
      to,
      ids: id ? [id] : undefined,
      reference: str(fd, "reference"),
      paidAt: str(fd, "paidAt") || undefined,
      reason: str(fd, "reason"),
    }),
    ...statement(userId),
  );
}
