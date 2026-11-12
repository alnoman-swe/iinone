"use server";

import { revalidatePath } from "next/cache";

import { send } from "@/lib/api";
import { refreshCycle } from "@/lib/refresh";
import type { ActionResult } from "@/lib/action-result";

/**
 * Appeals and complaints, posting to /api/cases. Every rule — who may handle
 * or decide, what closing needs — is enforced by the API; a refusal comes
 * back as a message beside the button.
 */

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

type Res<T> = { data: T } | { error: string };

function done(id: string, cycleId: string | null, res: Res<unknown>): ActionResult {
  if ("error" in res) return res;
  revalidatePath("/cases");
  revalidatePath(`/cases/${id}`);
  if (cycleId) refreshCycle(cycleId);
  return { ok: true };
}

export async function createCase(_prev: unknown, formData: FormData): Promise<ActionResult> {
  const cycleId = str(formData, "cycleId");
  const res = await send<{ id: string }>("POST", "/cases", {
    kind: str(formData, "kind"),
    subject: str(formData, "subject"),
    description: str(formData, "description"),
    raisedByName: str(formData, "raisedByName"),
    raisedByEmail: str(formData, "raisedByEmail"),
    cycleId: cycleId || undefined,
  });
  if ("error" in res) return res;
  revalidatePath("/cases");
  if (cycleId) refreshCycle(cycleId);
  return { ok: true, created: res.data.id };
}

export async function validateCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const valid = str(formData, "valid") === "yes";
  return done(
    id,
    cycleId,
    await send("POST", `/cases/${id}/validate`, {
      valid,
      handlerId: str(formData, "handlerId") || undefined,
      aboutClient: formData.get("aboutClient") === "on",
      subjectUserId: str(formData, "subjectUserId") || undefined,
      note: str(formData, "note"),
    }),
  );
}

export async function updateCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  return done(
    id,
    cycleId,
    await send("POST", `/cases/${id}/update`, {
      investigation: formData.has("investigation") ? str(formData, "investigation") : undefined,
      message: str(formData, "message"),
      notify: formData.get("notify") === "on",
    }),
  );
}

export async function referCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  return done(id, cycleId, await send("POST", `/cases/${id}/refer`, { message: str(formData, "message") }));
}

export async function decideCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  return done(
    id,
    cycleId,
    await send("POST", `/cases/${id}/decide`, {
      outcome: str(formData, "outcome"),
      decision: str(formData, "decision"),
      correctiveAction: str(formData, "correctiveAction"),
      publicDisclosure: str(formData, "publicDisclosure"),
    }),
  );
}

export async function closeCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  return done(
    id,
    cycleId,
    await send("POST", `/cases/${id}/close`, {
      correctiveAction: formData.has("correctiveAction") ? str(formData, "correctiveAction") : undefined,
      publicDisclosure: str(formData, "publicDisclosure") || undefined,
      note: str(formData, "note"),
    }),
  );
}

export async function linkCase(id: string, cycleId: string | null, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const next = str(formData, "cycleId");
  const res = await send("POST", `/cases/${id}/link`, { cycleId: next || undefined });
  if (next) refreshCycle(next);
  return done(id, cycleId, res);
}
