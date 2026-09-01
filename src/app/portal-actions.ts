"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { isClient, clientFindingPatch, clientProposalDecision, sitesLocked } from "@/lib/portal";
import { generateFromAcceptedProposal } from "@/lib/invoicing-server";
import { requireClientCycle } from "@/lib/portal-server";
import { refreshCycle, refreshOrganizationCycles } from "@/lib/refresh";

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
