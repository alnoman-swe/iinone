"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { isClient, clientFindingPatch, clientProposalDecision, sitesLocked } from "@/lib/portal";
import { generateFromAcceptedProposal } from "@/lib/invoicing-server";
import { requireClientCycle } from "@/lib/portal-server";
import { refreshCycle, refreshOrganizationCycles } from "@/lib/refresh";
import type { ActionResult } from "@/lib/action-result";

/**
 * Everything a client may write. Each action re-derives the owning cycle from
 * the record itself and re-checks ownership, so an id guessed from another
 * organisation fails here rather than at the page that would have hidden it.
 */

/** Both surfaces. A client's write has to reach the register too. */
const refresh = refreshCycle;

async function log(cycleId: string, action: string) {
  const actor = await currentActor();
  await prisma.auditLog.create({ data: { cycleId, actorId: actor.id, action, detail: "via client portal" } });
}

/** The client of the organisation the site belongs to, or a thrown refusal. */
async function requireOwnOrganization() {
  const actor = await currentActor();
  if (!isClient(actor.roles) || !actor.organizationId) throw new Error("Not permitted.");
  return actor.organizationId;
}

/**
 * Sites and contacts belong to the organisation, but the audit trail is
 * per-cycle and the manday calculation is per-cycle, so an organisation-level
 * change is recorded against every cycle it affects. ISO 17021-1 §9.1.2: how an
 * audit came to be sized the way it was has to remain reconstructable.
 */
async function logAcrossOrganization(organizationId: string, action: string) {
  const [actor, cycles] = await Promise.all([
    currentActor(),
    prisma.certificationCycle.findMany({ where: { organizationId }, select: { id: true } }),
  ]);
  await prisma.auditLog.createMany({
    data: cycles.map((c) => ({
      cycleId: c.id,
      actorId: actor.id,
      action,
      detail: "via client portal",
    })),
  });
  refreshOrganizationCycles(cycles.map((c) => c.id));
}

// ------------------------------------------------------------------- findings

export async function clientRespondToFinding(findingId: string, formData: FormData) {
  const finding = await prisma.finding.findUniqueOrThrow({
    where: { id: findingId },
    include: { auditEvent: true },
  });
  const { cycle } = await requireClientCycle(finding.auditEvent.cycleId);

  if (finding.status === "CLOSED")
    return { error: "This finding is closed and can no longer be answered." };

  await prisma.finding.update({
    where: { id: findingId },
    data: clientFindingPatch({
      correction: String(formData.get("correction") ?? ""),
      rootCause: String(formData.get("rootCause") ?? ""),
      correctiveAction: String(formData.get("correctiveAction") ?? ""),
    }),
  });
  await log(cycle.id, `Client responded to finding ${finding.reference}`);
  refresh(cycle.id);
  return { ok: true };
}

// ------------------------------------------------------------------- proposal

export async function clientDecideProposal(proposalId: string, decision: string) {
  const proposal = await prisma.proposal.findUniqueOrThrow({ where: { id: proposalId } });
  const { cycle } = await requireClientCycle(proposal.cycleId);

  const outcome = clientProposalDecision(proposal, decision);
  if ("error" in outcome) return outcome;

  await prisma.proposal.update({
    where: { id: proposalId },
    data: { status: outcome.status, decidedAt: new Date() },
  });
  await log(cycle.id, `Client ${outcome.status.toLowerCase()} proposal v${proposal.version}`);

  // The same consequence as staff recording the acceptance in `actions.ts`:
  // an accepted proposal becomes draft invoices. It has to live on both paths,
  // or a proposal accepted in the portal would never be billed.
  if (outcome.status === "ACCEPTED") {
    const generated = await generateFromAcceptedProposal(cycle.id);
    if ((generated.created ?? 0) > 0) {
      await log(cycle.id, `${generated.created} invoice(s) drafted from the accepted proposal`);
    }
    revalidatePath("/invoices");
  }

  refresh(cycle.id);
  return { ok: true };
}

// -------------------------------------------------------------- organisation

export async function clientSaveContact(formData: FormData) {
  const organizationId = await requireOwnOrganization();
  await prisma.organization.update({
    where: { id: organizationId },
    data: {
      contactName: String(formData.get("contactName") ?? ""),
      contactEmail: String(formData.get("contactEmail") ?? ""),
      contactPhone: String(formData.get("contactPhone") ?? ""),
      address: String(formData.get("address") ?? ""),
      website: String(formData.get("website") ?? ""),
    },
  });
  await logAcrossOrganization(organizationId, "Client updated the organisation contact details");
  return { ok: true };
}

/**
 * Site count and headcount feed the manday calculation, so they stop being the
 * client's to change the moment an APR built on them is approved.
 */
async function assertSitesEditable(organizationId: string) {
  const aprs = await prisma.apr.findMany({
    where: { cycle: { organizationId } },
    select: { status: true },
  });
  if (sitesLocked(aprs))
    return "Your audit programme has been approved, so site details are now fixed. Contact us to change them.";
  return null;
}

export async function clientSaveSite(siteId: string | null, formData: FormData) {
  const organizationId = await requireOwnOrganization();
  const locked = await assertSitesEditable(organizationId);
  if (locked) return { error: locked };

  const data = {
    name: String(formData.get("name") ?? ""),
    address: String(formData.get("address") ?? ""),
    employees: Number(formData.get("employees") ?? 0),
    processes: String(formData.get("processes") ?? ""),
  };
  if (!data.name.trim()) return { error: "A site needs a name." };

  if (siteId) {
    // The where clause carries the ownership check: a foreign id updates nothing.
    const { count } = await prisma.site.updateMany({ where: { id: siteId, organizationId }, data });
    if (count === 0) return { error: "Not permitted." };
    await logAcrossOrganization(organizationId, `Client updated site "${data.name}" (${data.employees} employees)`);
  } else {
    await prisma.site.create({ data: { ...data, organizationId } });
    await logAcrossOrganization(organizationId, `Client added site "${data.name}" (${data.employees} employees)`);
  }
  return { ok: true };
}

export async function clientRemoveSite(siteId: string) {
  const organizationId = await requireOwnOrganization();
  const locked = await assertSitesEditable(organizationId);
  if (locked) return { error: locked };

  const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } });
  if (site.isHeadOffice) return { error: "The head office cannot be removed." };

  await prisma.site.deleteMany({ where: { id: siteId, organizationId } });
  await logAcrossOrganization(organizationId, `Client removed site "${site.name}"`);
  return { ok: true };
}

// -------------------------------------------------------------- notifications

/** The portal bell's "Mark all as read". Same stamp the staff feed page writes. */
export async function clientMarkNotificationsRead() {
  const actor = await currentActor();
  if (!isClient(actor.roles)) throw new Error("Not permitted.");
  await prisma.user.update({ where: { id: actor.id }, data: { activitySeenAt: new Date() } });
  revalidatePath("/portal", "layout");
}

// ---------------------------------------------------------------------- files

const MAX_FILE = 10 * 1024 * 1024;
/** What a certification file actually is. Anything else is refused, not stored. */
const ALLOWED = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|png|jpe?g|webp|zip)$/i;
const CATEGORIES = ["MS_DOCS", "EVIDENCE", "OTHER"];

export async function clientUploadFile(cycleId: string, formData: FormData): Promise<ActionResult> {
  const { actor, cycle } = await requireClientCycle(cycleId);

  const files = formData.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Choose a file to upload." };
  for (const f of files) {
    if (!ALLOWED.test(f.name)) return { error: `${f.name}: upload PDF, Office, image, CSV, text or ZIP files.` };
    if (f.size > MAX_FILE) return { error: `${f.name} is over 10 MB. Split it or compress it first.` };
  }

  // Evidence must point at a finding on this certification; anything else is filed as a document.
  const findingId = String(formData.get("findingId") ?? "");
  const finding = findingId
    ? cycle.auditEvents.flatMap((a) => a.findings).find((f) => f.id === findingId)
    : undefined;
  if (findingId && !finding) return { error: "That finding is not on this certification." };
  const category = finding ? "EVIDENCE" : String(formData.get("category") ?? "OTHER");
  if (!CATEGORIES.includes(category)) return { error: "Choose what the file is." };

  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  for (const f of files)
    await prisma.clientFile.create({
      data: {
        cycleId,
        findingId: finding?.id ?? null,
        category,
        name: f.name.slice(0, 200),
        mime: f.type || "application/octet-stream",
        size: f.size,
        data: new Uint8Array(await f.arrayBuffer()),
        note,
        uploadedById: actor.id,
        uploadedByName: actor.name,
      },
    });

  await log(
    cycleId,
    `Uploaded ${files.length === 1 ? files[0].name : `${files.length} files`}${finding ? ` as evidence for ${finding.reference}` : ""}`,
  );
  refresh(cycleId);
  return { ok: true };
}

/** A client may withdraw their own upload; staff copies are never touched here. */
export async function clientDeleteFile(fileId: string): Promise<ActionResult> {
  const file = await prisma.clientFile.findUnique({ where: { id: fileId }, select: { cycleId: true, name: true, uploadedById: true } });
  if (!file) return { error: "That file no longer exists." };
  const { actor } = await requireClientCycle(file.cycleId);
  if (file.uploadedById !== actor.id) return { error: "Only the person who uploaded a file can remove it." };

  await prisma.clientFile.delete({ where: { id: fileId } });
  await log(file.cycleId, `Removed uploaded file ${file.name}`);
  refresh(file.cycleId);
  return { ok: true };
}
