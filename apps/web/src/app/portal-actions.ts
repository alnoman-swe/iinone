"use server";

import { revalidatePath } from "next/cache";

import { send, sendForm } from "@/lib/api";
import { refreshCycle, refreshOrganizationCycles } from "@/lib/refresh";
import type { ActionResult } from "@/lib/action-result";

/**
 * Everything a client may write, posting to /api/portal. The API re-derives
 * the owning cycle from the record itself and re-checks ownership, so an id
 * guessed from another organisation fails there.
 */

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

type Res<T> = { data: T } | { error: string };

/** Both surfaces: a client's write has to reach the register too. */
const cycleDone = (res: Res<{ cycleId: string }>): ActionResult => {
  if ("error" in res) return res;
  refreshCycle(res.data.cycleId);
  return { ok: true };
};

/** Organisation-level changes go stale on every cycle the organisation holds. */
const orgDone = (res: Res<{ cycleIds: string[] }>): ActionResult => {
  if ("error" in res) return res;
  refreshOrganizationCycles(res.data.cycleIds);
  return { ok: true };
};

export async function clientRespondToFinding(findingId: string, formData: FormData) {
  return cycleDone(
    await send<{ cycleId: string }>("POST", `/portal/findings/${findingId}/respond`, {
      correction: str(formData, "correction"),
      rootCause: str(formData, "rootCause"),
      correctiveAction: str(formData, "correctiveAction"),
    }),
  );
}

/**
 * Accepting here has the same consequence as staff recording it: draft
 * invoices. An acceptance carries the signer's electronic signature.
 */
export async function clientDecideProposal(
  proposalId: string,
  decision: string,
  signature?: { signerName: string; signerTitle: string; signature: string; consent: boolean },
) {
  const res = await send<{ cycleId: string }>("POST", `/portal/proposals/${proposalId}/decide`, {
    decision,
    ...signature,
  });
  if (!("error" in res) && decision === "ACCEPTED") revalidatePath("/invoices");
  return cycleDone(res);
}

export async function clientSaveContact(formData: FormData) {
  return orgDone(
    await send<{ cycleIds: string[] }>("PUT", "/portal/organisation", {
      contactName: str(formData, "contactName"),
      contactEmail: str(formData, "contactEmail"),
      contactPhone: str(formData, "contactPhone"),
      address: str(formData, "address"),
      website: str(formData, "website"),
    }),
  );
}

export async function clientSaveSite(siteId: string | null, formData: FormData) {
  const site = {
    name: str(formData, "name"),
    address: str(formData, "address"),
    employees: Number(formData.get("employees") ?? 0),
    processes: str(formData, "processes"),
  };
  return orgDone(
    siteId
      ? await send<{ cycleIds: string[] }>("PUT", `/portal/sites/${siteId}`, site)
      : await send<{ cycleIds: string[] }>("POST", "/portal/sites", site),
  );
}

export async function clientRemoveSite(siteId: string) {
  return orgDone(await send<{ cycleIds: string[] }>("DELETE", `/portal/sites/${siteId}`));
}

/** The portal bell's "Mark all as read". Same stamp the staff feed page writes. */
export async function clientMarkNotificationsRead() {
  const res = await send("POST", "/activity/seen");
  if ("error" in res) throw new Error(res.error);
  revalidatePath("/portal", "layout");
}

export async function clientUploadFile(cycleId: string, formData: FormData): Promise<ActionResult> {
  return cycleDone(await sendForm<{ cycleId: string }>(`/portal/cycles/${cycleId}/files`, formData));
}

/** A client may withdraw their own upload; staff copies are never touched here. */
export async function clientDeleteFile(fileId: string): Promise<ActionResult> {
  return cycleDone(await send<{ cycleId: string }>("DELETE", `/portal/files/${fileId}`));
}

/** Agree the audit plan, or object to it with a reason (ISO 17021-1 §9.2.3.4–5). */
export async function clientAnswerPlan(auditEventId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  return cycleDone(
    await send<{ cycleId: string }>("POST", `/portal/audits/${auditEventId}/plan`, {
      answer: str(formData, "answer"),
      note: str(formData, "note"),
    }),
  );
}

/** Raise an appeal or a complaint on this certification (ISO 17021-1 §9.7, §9.8). */
export async function clientRaiseCase(cycleId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const res = await send<{ id: string; reference: string }>("POST", `/portal/cycles/${cycleId}/cases`, {
    kind: str(formData, "kind"),
    subject: str(formData, "subject"),
    description: str(formData, "description"),
  });
  if ("error" in res) return res;
  revalidatePath(`/portal/${cycleId}/cases`);
  refreshCycle(cycleId);
  return { ok: true, created: res.data.reference };
}
