"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma, rawPrisma } from "@/lib/db";
import { sendAuthLink } from "@/lib/auth-server";
import { log } from "@/lib/audit-log";
import { currentActor } from "@/lib/session";
import { requireStaff } from "@/lib/portal-server";
import { refreshOrganizationCycles } from "@/lib/refresh";
import { createLead, nextReference } from "@/lib/lead-server";
import { addSiteFor, removeSiteById } from "@/lib/site-server";
import type { ActionResult } from "@/lib/action-result";

/**
 * The client record.
 *
 * An organisation outlives any one certification — it is re-audited every three
 * years, may hold several schemes at once, and is a client long before the first
 * cycle exists. These actions therefore write at the organisation, and fan the
 * revalidation out across every cycle that reads what changed.
 */

const refreshClient = async (organizationId: string) => {
  const cycles = await prisma.certificationCycle.findMany({
    where: { organizationId },
    select: { id: true },
  });
  refreshOrganizationCycles(cycles.map((c) => c.id));
  revalidatePath("/clients", "layout");
  revalidatePath(`/clients/${organizationId}`, "layout");
};

/** Recorded against every cycle the client holds, so no file is missing it. */
async function logForClient(organizationId: string, action: string) {
  const [actor, cycles] = await Promise.all([
    currentActor(),
    prisma.certificationCycle.findMany({ where: { organizationId }, select: { id: true } }),
  ]);

  if (cycles.length === 0) {
    await prisma.auditLog.create({ data: { organizationId, actorId: actor.id, action } });
    return;
  }
  await prisma.auditLog.createMany({
    data: cycles.map((c) => ({ cycleId: c.id, organizationId, actorId: actor.id, action })),
  });
}

const orgFields = (formData: FormData) => ({
  name: String(formData.get("name") ?? "").trim(),
  country: String(formData.get("country") ?? ""),
  address: String(formData.get("address") ?? ""),
  website: String(formData.get("website") ?? ""),
  sector: String(formData.get("sector") ?? ""),
  naceCode: String(formData.get("naceCode") ?? ""),
  contactName: String(formData.get("contactName") ?? ""),
  contactEmail: String(formData.get("contactEmail") ?? ""),
  contactPhone: String(formData.get("contactPhone") ?? ""),
  billingEmail: String(formData.get("billingEmail") ?? ""),
  baseCurrency: String(formData.get("baseCurrency") ?? "USD"),
});

/**
 * A client on the books without a certification yet — a prospect met at a
 * conference, or the organisation behind a booked call. Ticking `openLead`
 * takes the normal lead path instead, so a sales record and a client record
 * are never two different ways of holding the same thing.
 */
export async function createClient(_prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const actor = await currentActor();
  const fields = orgFields(formData);
  if (!fields.name) return { error: "A client needs a registered name." };

  const employees = Math.max(1, Number(formData.get("employees") ?? 1));

  if (formData.get("openLead") === "on") {
    const { org } = await createLead({
      ...fields,
      employees,
      standards: formData.getAll("standards").map(String),
      source: String(formData.get("source") ?? "") || "Added by hand",
      ownerId: actor.id,
      actorId: actor.id,
    });
    revalidatePath("/pipeline");
    revalidatePath("/clients");
    redirect(`/clients/${org.id}`);
  }

  const org = await prisma.organization.create({
    data: {
      ...fields,
      sites: { create: { name: "Head office", employees, isHeadOffice: true } },
    },
  });
  await prisma.auditLog.create({
    data: { organizationId: org.id, actorId: actor.id, action: `Client added: ${org.name}` },
  });
  revalidatePath("/clients");
  redirect(`/clients/${org.id}`);
}

export async function updateClient(id: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const fields = orgFields(formData);
  if (!fields.name) return { error: "A client needs a registered name." };

  await prisma.organization.update({ where: { id }, data: fields });
  await logForClient(id, "Client details updated");
  await refreshClient(id);
  return { saved: new Date().toISOString() };
}

/** A second scheme, or the next three-year cycle, for a client already on file. */
export async function openCycleForClient(organizationId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const actor = await currentActor();

  const [reference, firstStage] = await Promise.all([
    nextReference(),
    prisma.pipelineStage.findFirst({ where: { archived: false }, orderBy: { order: "asc" } }),
  ]);

  const cycle = await prisma.certificationCycle.create({
    data: {
      reference,
      organizationId,
      ownerId: actor.id,
      source: String(formData.get("source") ?? ""),
      estimatedValue: Number(formData.get("estimatedValue") ?? 0),
      schemes: JSON.stringify(formData.getAll("standards").map((s) => ({ scheme: String(s) }))),
      scopeStatement: String(formData.get("scopeStatement") ?? ""),
      stageId: firstStage?.id ?? null,
      stageEnteredAt: firstStage ? new Date() : null,
    },
  });
  await prisma.auditLog.create({
    data: {
      cycleId: cycle.id,
      organizationId,
      actorId: actor.id,
      action: "Cycle opened",
      toState: "LEAD",
    },
  });

  revalidatePath("/pipeline");
  revalidatePath("/register");
  await refreshClient(organizationId);
  redirect(`/cycles/${cycle.id}`);
}

// ------------------------------------------------------------------- sites

export async function addClientSite(organizationId: string, _prev: unknown, formData: FormData): Promise<ActionResult> {
  await requireStaff();
  const site = await addSiteFor(organizationId, {
    name: String(formData.get("name") ?? ""),
    address: String(formData.get("address") ?? ""),
    employees: Number(formData.get("employees") ?? 0),
    kind: String(formData.get("kind") ?? "SATELLITE"),
    processes: String(formData.get("processes") ?? ""),
  });
  if (!site) return { error: "A site needs a name." };

  await logForClient(organizationId, `Site added: ${site.name}`);
  await refreshClient(organizationId);
  return { created: site.id };
}

export async function removeClientSite(organizationId: string, siteId: string): Promise<ActionResult> {
  await requireStaff();
  const site = await removeSiteById(siteId);
  if (!site) return { error: "The last site cannot be removed — the duration tables need it." };

  await logForClient(organizationId, `Site removed: ${site.name}`);
  await refreshClient(organizationId);
  return { ok: true };
}

/**
 * Opens the portal to the organisation's named contact: a CLIENT user scoped
 * to them, and an invite so they can choose a password. Their email is the
 * one globally unique thing about them, so it is checked across every body.
 */
export async function inviteClientUser(organizationId: string): Promise<ActionResult> {
  const actor = await requireStaff();
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
  const email = org.contactEmail.trim().toLowerCase();
  if (!email.includes("@")) return { error: "Add a contact email address to the client first." };
  if (await rawPrisma.user.findUnique({ where: { email } }))
    return { error: "That email address already has an account." };

  const user = await prisma.user.create({
    data: { name: org.contactName || org.name, email, roles: "CLIENT", organizationId },
  });
  await sendAuthLink(user.id, "INVITE", actor.bodyId);
  await log(null, "Client invited to the portal", "", "", `${user.name} <${email}> — ${org.name}`);
  revalidatePath(`/clients/${organizationId}`);
  redirect(`/settings/people/${user.id}`);
}
