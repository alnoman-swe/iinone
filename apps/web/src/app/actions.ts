"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { send } from "@/lib/api";
import { requireStaff } from "@/lib/portal-server";
import { refreshCycle } from "@/lib/refresh";
import type { FormSchema } from "@iinone/core/forms";
import type { State } from "@iinone/core/domain";
import type { FeeInput } from "@iinone/core/manday/fees";
import type { AuditInput } from "@iinone/core/manday/types";
import type { ActionResult } from "@/lib/action-result";

/** Both surfaces. See `refreshCycle` — the client portal reads these records too. */
const refresh = refreshCycle;

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

// ------------------------------------------------------------- the lifecycle
// Cycle actions post to /api/cycles; the rules live in the API's CyclesService.

export async function moveCycle(cycleId: string, to: State): Promise<ActionResult> {
  const res = await send("POST", `/cycles/${cycleId}/transition`, { to });
  if ("error" in res) return res;
  refresh(cycleId);
  return { ok: true };
}

// ------------------------------------------------------------ sales pipeline
// The board posts to /api/pipeline; moving a card into a column mapped to a
// lifecycle state drives the real transition through the same guards.

export async function moveLead(cycleId: string, stageId: string): Promise<ActionResult> {
  const res = await send("POST", `/pipeline/leads/${cycleId}/move`, { stageId });
  if ("error" in res) return res;
  revalidatePath("/pipeline");
  refresh(cycleId);
  return { ok: true };
}

export async function updateLead(cycleId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const res = await send("PUT", `/pipeline/leads/${cycleId}`, {
    ownerId: str(formData, "ownerId"),
    estimatedValue: Number(formData.get("estimatedValue") ?? 0),
    source: str(formData, "source"),
    nextAction: str(formData, "nextAction"),
    nextActionAt: str(formData, "nextActionAt"),
    lostReason: str(formData, "lostReason"),
    scopeStatement: str(formData, "scopeStatement"),
    standards: formData.getAll("standards").map(String),
    contactName: str(formData, "contactName"),
    contactEmail: str(formData, "contactEmail"),
    contactPhone: str(formData, "contactPhone"),
  });
  if ("error" in res) return res;
  revalidatePath("/pipeline");
  refresh(cycleId);
  return { saved: new Date().toISOString() };
}

/** The column fields, read once so create and update cannot drift apart. */
const stageFields = (formData: FormData) => ({
  name: str(formData, "name"),
  probability: Number(formData.get("probability") ?? 0),
  pen: str(formData, "pen") || "blue",
  kind: str(formData, "kind") || "OPEN",
  mapsToState: str(formData, "mapsToState"),
  wipLimit: Number(formData.get("wipLimit") ?? 0),
  staleAfter: Number(formData.get("staleAfter") ?? 0),
  guidance: str(formData, "guidance"),
});

export async function createStage(_prev: unknown, formData: FormData) {
  const res = await send<{ id: string }>("POST", "/pipeline/stages", stageFields(formData));
  if ("error" in res) return res;
  const { id } = res.data;
  revalidatePath("/pipeline", "layout");
  return { created: id };
}

export async function updateStage(id: string, _prev: unknown, formData: FormData) {
  const res = await send("PATCH", `/pipeline/stages/${id}`, stageFields(formData));
  if ("error" in res) return res;
  revalidatePath("/pipeline", "layout");
  return { saved: new Date().toISOString() };
}

/** Swaps order with the neighbour, so the board never has duplicate positions. */
export async function reorderStage(id: string, direction: "up" | "down") {
  const res = await send("POST", `/pipeline/stages/${id}/reorder`, { direction });
  if ("error" in res) return res;
  revalidatePath("/pipeline", "layout");
}

export async function archiveStage(id: string): Promise<ActionResult> {
  const res = await send("POST", `/pipeline/stages/${id}/archive`);
  if ("error" in res) return res;
  revalidatePath("/pipeline", "layout");
  return { ok: true };
}

/** `scope` is "" for a cycle-level document and an audit visit id for a per-visit one. */
export async function saveForm(cycleId: string, templateKey: string, data: Record<string, unknown>, scope = "") {
  const res = await send("PUT", `/cycles/${cycleId}/forms/${templateKey}`, { data, scope });
  if ("error" in res) return res;
  refresh(cycleId);
}

/** Submission freezes the record; the application also moves the cycle to review. */
export async function submitForm(cycleId: string, templateKey: string, scope = ""): Promise<ActionResult> {
  const res = await send("POST", `/cycles/${cycleId}/forms/${templateKey}/submit`, { scope });
  if ("error" in res) return res;
  refresh(cycleId);
  return { ok: true };
}

/** Reopening unfreezes: the draft follows the live template again. */
export async function reopenForm(cycleId: string, templateKey: string, scope = "") {
  const res = await send("POST", `/cycles/${cycleId}/forms/${templateKey}/reopen`, { scope });
  if ("error" in res) return res;
  refresh(cycleId);
}

export async function startForm(cycleId: string, templateKey: string, scope = "") {
  await requireStaff();
  const refused = await saveForm(cycleId, templateKey, {}, scope);
  if (refused) return refused;
  redirect(`/cycles/${cycleId}/documents/${templateKey}${scope ? `?visit=${scope}` : ""}`);
}

// ------------------------------------------------------------- form templates

export async function saveTemplate(key: string, schema: FormSchema, name: string): Promise<ActionResult> {
  const res = await send("PUT", `/settings/templates/${key}`, { schema, name });
  if ("error" in res) return res;
  revalidatePath("/forms", "layout");
  revalidatePath("/cycles", "layout");
  return { ok: true };
}

export async function createTemplate(formData: FormData) {
  if (!str(formData, "name").trim()) return;
  const res = await send<{ key: string }>("POST", "/settings/templates", {
    name: str(formData, "name"),
    category: str(formData, "category") || "GENERAL",
  });
  if ("error" in res) return res;
  const { key } = res.data;
  redirect(`/forms/${key}`);
}

export async function duplicateTemplate(key: string): Promise<ActionResult> {
  const res = await send<{ key: string }>("POST", `/settings/templates/${key}/duplicate`);
  if ("error" in res) return res;
  redirect(`/forms/${res.data.key}`);
}

export async function archiveTemplate(key: string): Promise<ActionResult> {
  const res = await send("POST", `/settings/templates/${key}/archive`);
  if ("error" in res) return res;
  revalidatePath("/forms", "layout");
  return { ok: true };
}

// ----------------------------------------------------- programme & proposal

export async function saveApr(cycleId: string, input: AuditInput, feeInput: FeeInput) {
  const res = await send("PUT", `/cycles/${cycleId}/apr`, { input, feeInput });
  if ("error" in res) return res;
  refresh(cycleId);
}

export async function approveApr(aprId: string): Promise<ActionResult> {
  const res = await send<{ cycleId: string }>("POST", `/aprs/${aprId}/approve`);
  if ("error" in res) return res;
  refresh(res.data.cycleId);
  return { ok: true };
}

export async function createProposal(cycleId: string): Promise<ActionResult> {
  const res = await send("POST", `/cycles/${cycleId}/proposals`);
  if ("error" in res) return res;
  refresh(cycleId);
  return { ok: true };
}

export async function setProposalStatus(proposalId: string, status: string) {
  const res = await send<{ cycleId: string }>("POST", `/proposals/${proposalId}/status`, { status });
  if ("error" in res) return res;
  const { cycleId } = res.data;
  if (status === "ACCEPTED") revalidatePath("/invoices");
  refresh(cycleId);
}

export async function addRisk(cycleId: string, formData: FormData) {
  const res = await send("POST", `/cycles/${cycleId}/risks`, {
    category: str(formData, "category") || "IMPARTIALITY",
    description: str(formData, "description"),
    likelihood: Number(formData.get("likelihood") ?? 1),
    impact: Number(formData.get("impact") ?? 1),
    treatment: str(formData, "treatment"),
  });
  if ("error" in res) return res;
  refresh(cycleId);
}

// ------------------------------------------------------------------- audits

export async function planAudit(cycleId: string, type: string) {
  const res = await send("POST", `/cycles/${cycleId}/audits`, { type });
  if ("error" in res) return res;
  refresh(cycleId);
}

/** Sites drive the manday calculation; editable until an APR is approved. */
export async function addSite(cycleId: string, formData: FormData) {
  if (!str(formData, "name").trim()) return;
  const res = await send("POST", `/cycles/${cycleId}/sites`, {
    name: str(formData, "name"),
    address: str(formData, "address"),
    employees: Number(formData.get("employees") ?? 0),
    kind: str(formData, "kind") || "SATELLITE",
    processes: str(formData, "processes"),
  });
  if ("error" in res) return res;
  refresh(cycleId);
}

export async function removeSite(cycleId: string, siteId: string) {
  // The last site can never go; the API says so, and the form shows it.
  const res = await send("DELETE", `/cycles/${cycleId}/sites/${siteId}`);
  if ("error" in res) return res;
  refresh(cycleId);
}

export async function assignTeamMember(auditEventId: string, formData: FormData) {
  const res = await send<{ cycleId: string }>("POST", `/audits/${auditEventId}/team`, {
    userId: str(formData, "userId"),
    role: str(formData, "role") || "AUDITOR",
  });
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

export async function removeTeamMember(memberId: string) {
  const res = await send<{ cycleId: string }>("DELETE", `/team-members/${memberId}`);
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

export async function completeAudit(auditEventId: string, formData: FormData) {
  const res = await send<{ cycleId: string }>("POST", `/audits/${auditEventId}/complete`, {
    actualStart: str(formData, "actualStart"),
    actualEnd: str(formData, "actualEnd"),
    conclusion: str(formData, "conclusion"),
    recommendation: str(formData, "recommendation"),
  });
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

/** The client agreed the audit plan outside the portal: by reply email, on a call. */
export async function recordPlanAgreement(auditEventId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const res = await send<{ cycleId: string }>("POST", `/audits/${auditEventId}/plan-agreement`, { how: str(formData, "how") });
  if ("error" in res) return res;
  refresh(res.data.cycleId);
  return { ok: true };
}

/** One day of auditing on a visit. Days need not be consecutive; travel is never logged. */
export async function addAuditDay(auditEventId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  const res = await send<{ cycleId: string }>("POST", `/audits/${auditEventId}/days`, {
    date: str(formData, "date"),
    siteId: str(formData, "siteId") || undefined,
    days: Number(str(formData, "days") || 1),
    note: str(formData, "note"),
  });
  if ("error" in res) return { error: res.error };
  refresh(res.data.cycleId);
  return { ok: true, saved: new Date().toISOString() };
}

export async function removeAuditDay(dayId: string) {
  const res = await send<{ cycleId: string }>("DELETE", `/audit-days/${dayId}`);
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

/** The advance-notice sweep: six months, three, one and one week before each audit falls due. */
export async function runAuditNotices() {
  await requireStaff();
  const res = await send<{ sent: number }>("POST", "/audit-notices");
  if ("error" in res) return res;
  revalidatePath("/schedule");
  revalidatePath("/invoices/outbox");
  return { sent: res.data.sent };
}

export async function addFinding(auditEventId: string, formData: FormData) {
  const res = await send<{ cycleId: string }>("POST", `/audits/${auditEventId}/findings`, {
    type: str(formData, "type") || "MINOR",
    clause: str(formData, "clause"),
    description: str(formData, "description"),
    evidence: str(formData, "evidence"),
  });
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

export async function updateFinding(findingId: string, formData: FormData) {
  const res = await send<{ cycleId: string }>("POST", `/findings/${findingId}`, {
    status: str(formData, "status") || "OPEN",
    correction: str(formData, "correction"),
    rootCause: str(formData, "rootCause"),
    correctiveAction: str(formData, "correctiveAction"),
  });
  if ("error" in res) return res;
  const { cycleId } = res.data;
  refresh(cycleId);
}

export async function recordReview(cycleId: string, formData: FormData) {
  const res = await send("POST", `/cycles/${cycleId}/reviews`, {
    type: str(formData, "type") || "APPLICATION",
    outcome: str(formData, "outcome") || "APPROVED",
    comments: str(formData, "comments"),
    auditEventId: str(formData, "auditEventId"),
  });
  if ("error" in res) return res;
  refresh(cycleId);
}

export async function createCycle(formData: FormData) {
  if (!str(formData, "name").trim()) return;
  const res = await send<{ id: string }>("POST", "/cycles", {
    name: str(formData, "name"),
    country: str(formData, "country"),
    sector: str(formData, "sector"),
    contactName: str(formData, "contactName"),
    contactEmail: str(formData, "contactEmail"),
    contactPhone: str(formData, "contactPhone"),
    employees: Number(formData.get("employees") ?? 1),
    source: str(formData, "source"),
    estimatedValue: Number(formData.get("estimatedValue") ?? 0),
    standards: formData.getAll("standards").map(String),
    nextAction: str(formData, "nextAction"),
    nextActionAt: str(formData, "nextActionAt"),
  });
  if ("error" in res) return res;
  const { id } = res.data;
  revalidatePath("/pipeline");
  revalidatePath("/clients");
  redirect(String(formData.get("returnTo") ?? `/cycles/${id}`));
}
