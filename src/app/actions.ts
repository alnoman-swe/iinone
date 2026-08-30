"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { APPLICATION_KEY, check, type Ctx, type WorkflowCycle } from "@/lib/workflow";
import { emptySchema, slug, type FormSchema } from "@/lib/forms";
import type { State } from "@/lib/domain";
import { computeAudit } from "@/lib/manday";
import { computeFees, type FeeInput } from "@/lib/manday/fees";
import type { AuditInput } from "@/lib/manday/types";
import { expiryOf } from "@/lib/schedule";

const WORKFLOW_INCLUDE = {
  forms: true,
  aprs: true,
  proposals: true,
  auditEvents: { include: { team: true, findings: true } },
  reviews: true,
  risks: true,
  certificate: true,
} as const;

async function loadCtx(cycleId: string): Promise<{ ctx: Ctx; cycle: WorkflowCycle }> {
  const [cycle, actor] = await Promise.all([
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: WORKFLOW_INCLUDE,
    }),
    currentActor(),
  ]);
  return { ctx: { cycle, actor }, cycle };
}

function refresh(cycleId: string) {
  revalidatePath("/");
  revalidatePath("/schedule");
  revalidatePath("/findings");
  revalidatePath(`/cycles/${cycleId}`, "layout");
}

async function log(cycleId: string, action: string, fromState = "", toState = "", detail = "") {
  const actor = await currentActor();
  await prisma.auditLog.create({
    data: { cycleId, actorId: actor.id, action, fromState, toState, detail },
  });
}

export async function switchActor(formData: FormData) {
  const id = String(formData.get("actorId") ?? "");
  (await cookies()).set("actor", id, { httpOnly: true, sameSite: "lax", path: "/" });
  revalidatePath("/", "layout");
}

const SCHEME_ABBREV: Record<string, string> = {
  ISO9001: "QM",
  ISO14001: "EM",
  ISO45001: "OH",
  ISO22000: "FS",
  ISO27001: "IS",
  ISO20000: "TS",
};

async function issueCertificate(cycleId: string) {
  const cycle = await prisma.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
  const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
  const abbrev = SCHEME_ABBREV[schemes[0]?.scheme] ?? "MS";
  const issueDate = new Date();
  const seq = (await prisma.certificate.count()) + 1;

  await prisma.certificate.create({
    data: {
      cycleId,
      number: `GRS/${abbrev}/${issueDate.getFullYear()}/${String(seq).padStart(4, "0")}`,
      schemes: schemes.map((s) => s.scheme).join(","),
      scope: cycle.scopeStatement,
      issueDate,
      expiryDate: expiryOf(issueDate),
    },
  });
  await prisma.certificationCycle.update({
    where: { id: cycleId },
    data: { decisionDate: issueDate, expiryDate: expiryOf(issueDate) },
  });
}

export async function moveCycle(cycleId: string, to: State) {
  const { ctx, cycle } = await loadCtx(cycleId);
  const blocked = check(ctx, to);
  if (blocked) return { error: blocked };

  await prisma.certificationCycle.update({ where: { id: cycleId }, data: { state: to } });
  await log(cycleId, `Moved to ${to}`, cycle.state, to);

  if (to === "CERTIFIED" && !cycle.certificate) await issueCertificate(cycleId);
  if (to === "SUSPENDED" || to === "WITHDRAWN") {
    await prisma.certificate.updateMany({ where: { cycleId }, data: { status: to } });
  }

  refresh(cycleId);
  return { ok: true };
}

export async function saveForm(
  cycleId: string,
  templateKey: string,
  data: Record<string, unknown>,
) {
  const template = await prisma.formTemplate.findUniqueOrThrow({ where: { key: templateKey } });
  await prisma.formRecord.upsert({
    where: { cycleId_templateKey: { cycleId, templateKey } },
    create: {
      cycleId,
      templateKey,
      templateVersion: template.version,
      title: template.name,
      data: JSON.stringify(data),
    },
    update: { data: JSON.stringify(data) },
  });
  refresh(cycleId);
}

export async function submitForm(cycleId: string, templateKey: string) {
  await prisma.formRecord.update({
    where: { cycleId_templateKey: { cycleId, templateKey } },
    data: { submittedAt: new Date() },
  });
  await log(cycleId, `${templateKey} submitted`);

  if (templateKey === APPLICATION_KEY) return moveCycle(cycleId, "APPLICATION_REVIEW");
  refresh(cycleId);
  return { ok: true };
}

export async function reopenForm(cycleId: string, templateKey: string) {
  await prisma.formRecord.update({
    where: { cycleId_templateKey: { cycleId, templateKey } },
    data: { submittedAt: null },
  });
  await log(cycleId, `${templateKey} reopened for editing`);
  refresh(cycleId);
}

export async function startForm(cycleId: string, templateKey: string) {
  await saveForm(cycleId, templateKey, {});
  redirect(`/cycles/${cycleId}/documents/${templateKey}`);
}

// ------------------------------------------------------------- form templates

export async function saveTemplate(key: string, schema: FormSchema, name: string) {
  await prisma.formTemplate.update({
    where: { key },
    data: { schema: JSON.stringify(schema), name, version: schema.version },
  });
  revalidatePath("/forms", "layout");
  revalidatePath("/cycles", "layout");
}

export async function createTemplate(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  const base = slug(name);
  let key = base;
  for (let n = 2; await prisma.formTemplate.findUnique({ where: { key } }); n += 1) {
    key = `${base}-${n}`;
  }

  await prisma.formTemplate.create({
    data: {
      key,
      name,
      category: String(formData.get("category") ?? "GENERAL"),
      schema: JSON.stringify(emptySchema(name)),
    },
  });
  redirect(`/forms/${key}`);
}

export async function duplicateTemplate(key: string) {
  const source = await prisma.formTemplate.findUniqueOrThrow({ where: { key } });
  const copyKey = `${source.key}-copy`;
  const existing = await prisma.formTemplate.findUnique({ where: { key: copyKey } });
  if (existing) return { error: "A copy already exists. Rename it before making another." };

  await prisma.formTemplate.create({
    data: {
      key: copyKey,
      name: `${source.name} (copy)`,
      category: source.category,
      intro: source.intro,
      schema: source.schema,
    },
  });
  redirect(`/forms/${copyKey}`);
}

export async function archiveTemplate(key: string) {
  const inUse = await prisma.formRecord.count({ where: { templateKey: key } });
  if (inUse > 0) {
    return {
      error: `${inUse} record(s) already use this template, so it cannot be removed. Archive it instead.`,
    };
  }
  await prisma.formTemplate.update({ where: { key }, data: { archived: true } });
  revalidatePath("/forms", "layout");
  return { ok: true };
}

export async function saveApr(cycleId: string, input: AuditInput, feeInput: FeeInput) {
  const derivation = computeAudit(input);
  const last = await prisma.apr.findFirst({ where: { cycleId }, orderBy: { version: "desc" } });
  const payload = {
    input: JSON.stringify(input),
    derivation: JSON.stringify(derivation),
    feeInput: JSON.stringify(feeInput),
  };

  // An approved APR is frozen. Editing it opens the next version instead.
  if (last && last.status === "DRAFT") {
    await prisma.apr.update({ where: { id: last.id }, data: payload });
  } else {
    const version = (last?.version ?? 0) + 1;
    await prisma.apr.create({ data: { cycleId, version, ...payload } });
    await log(cycleId, `APR v${version} drafted`);
  }

  refresh(cycleId);
}

export async function approveApr(aprId: string) {
  const actor = await currentActor();
  if (!actor.roles.includes("SCHEME_MANAGER")) {
    return { error: "Only the Scheme Manager may approve an audit programme." };
  }
  const apr = await prisma.apr.update({
    where: { id: aprId },
    data: { status: "APPROVED", approvedById: actor.id, approvedAt: new Date() },
  });
  await log(apr.cycleId, `APR v${apr.version} approved`);
  refresh(apr.cycleId);
  return { ok: true };
}

export async function createProposal(cycleId: string) {
  const apr = await prisma.apr.findFirst({
    where: { cycleId, status: "APPROVED" },
    orderBy: { version: "desc" },
  });
  if (!apr) return { error: "Approve an audit programme before issuing a proposal." };

  const fees = computeFees(JSON.parse(apr.derivation), JSON.parse(apr.feeInput));
  const last = await prisma.proposal.findFirst({
    where: { cycleId },
    orderBy: { version: "desc" },
  });

  const proposal = await prisma.proposal.create({
    data: {
      cycleId,
      aprId: apr.id,
      version: (last?.version ?? 0) + 1,
      currency: fees.currency,
      total: fees.total,
      validUntil: new Date(Date.now() + 60 * 86_400_000),
    },
  });
  await log(cycleId, `Proposal v${proposal.version} drafted`);
  refresh(cycleId);
  return { ok: true };
}

export async function setProposalStatus(proposalId: string, status: string) {
  const proposal = await prisma.proposal.update({
    where: { id: proposalId },
    data: {
      status,
      sentAt: status === "SENT" ? new Date() : undefined,
      decidedAt: status === "ACCEPTED" || status === "DECLINED" ? new Date() : undefined,
    },
  });
  await log(proposal.cycleId, `Proposal v${proposal.version} ${status.toLowerCase()}`);
  refresh(proposal.cycleId);
}

export async function addRisk(cycleId: string, formData: FormData) {
  await prisma.risk.create({
    data: {
      cycleId,
      category: String(formData.get("category") ?? "IMPARTIALITY"),
      description: String(formData.get("description") ?? ""),
      likelihood: Number(formData.get("likelihood") ?? 1),
      impact: Number(formData.get("impact") ?? 1),
      treatment: String(formData.get("treatment") ?? ""),
    },
  });
  await log(cycleId, "Impartiality risk recorded");
  refresh(cycleId);
}

export async function planAudit(cycleId: string, type: string) {
  const apr = await prisma.apr.findFirst({
    where: { cycleId, status: "APPROVED" },
    orderBy: { version: "desc" },
  });
  const stages = apr ? JSON.parse(apr.derivation).stages : null;

  await prisma.auditEvent.create({
    data: { cycleId, type, mandays: stages?.[type] ?? 0 },
  });
  await log(cycleId, `${type} audit planned`);
  refresh(cycleId);
}

export async function assignTeamMember(auditEventId: string, formData: FormData) {
  const event = await prisma.auditEvent.update({
    where: { id: auditEventId },
    data: {
      team: {
        create: {
          userId: String(formData.get("userId")),
          role: String(formData.get("role") ?? "AUDITOR"),
        },
      },
    },
  });
  refresh(event.cycleId);
}

export async function removeTeamMember(memberId: string) {
  const member = await prisma.auditTeamMember.delete({
    where: { id: memberId },
    include: { auditEvent: true },
  });
  refresh(member.auditEvent.cycleId);
}

export async function completeAudit(auditEventId: string, formData: FormData) {
  const event = await prisma.auditEvent.update({
    where: { id: auditEventId },
    data: {
      status: "COMPLETE",
      actualStart: new Date(String(formData.get("actualStart") || Date.now())),
      actualEnd: new Date(String(formData.get("actualEnd") || Date.now())),
      conclusion: String(formData.get("conclusion") ?? ""),
      recommendation: String(formData.get("recommendation") ?? ""),
    },
  });
  await log(event.cycleId, `${event.type} audit reported complete`);
  refresh(event.cycleId);
}

export async function addFinding(auditEventId: string, formData: FormData) {
  const type = String(formData.get("type") ?? "MINOR");
  const [count, event] = await Promise.all([
    prisma.finding.count({ where: { auditEventId } }),
    prisma.auditEvent.findUniqueOrThrow({ where: { id: auditEventId } }),
  ]);
  const prefix = event.type === "STAGE1" ? "S1" : event.type === "STAGE2" ? "S2" : "SV";

  await prisma.finding.create({
    data: {
      auditEventId,
      reference: `${prefix}-${String(count + 1).padStart(2, "0")}`,
      clause: String(formData.get("clause") ?? ""),
      type,
      description: String(formData.get("description") ?? ""),
      evidence: String(formData.get("evidence") ?? ""),
      dueDate: type === "OFI" ? null : new Date(Date.now() + (type === "MAJOR" ? 60 : 90) * 86_400_000),
    },
  });
  await log(event.cycleId, `${type} finding raised on ${event.type}`);
  refresh(event.cycleId);
}

export async function updateFinding(findingId: string, formData: FormData) {
  const status = String(formData.get("status") ?? "OPEN");
  const finding = await prisma.finding.update({
    where: { id: findingId },
    data: {
      status,
      correction: String(formData.get("correction") ?? ""),
      rootCause: String(formData.get("rootCause") ?? ""),
      correctiveAction: String(formData.get("correctiveAction") ?? ""),
      closedAt: status === "CLOSED" ? new Date() : null,
    },
    include: { auditEvent: true },
  });
  await log(finding.auditEvent.cycleId, `Finding ${finding.reference} moved to ${status}`);
  refresh(finding.auditEvent.cycleId);
}

export async function recordReview(cycleId: string, formData: FormData) {
  const actor = await currentActor();
  const type = String(formData.get("type") ?? "APPLICATION");

  await prisma.review.create({
    data: {
      cycleId,
      auditEventId: (formData.get("auditEventId") as string) || null,
      type,
      outcome: String(formData.get("outcome") ?? "APPROVED"),
      reviewerId: actor.id,
      comments: String(formData.get("comments") ?? ""),
      completedAt: new Date(),
    },
  });
  await log(cycleId, `${type} review recorded by ${actor.name}`);
  refresh(cycleId);
}

export async function createCycle(formData: FormData) {
  const actor = await currentActor();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  const org = await prisma.organization.create({
    data: {
      name,
      country: String(formData.get("country") ?? ""),
      sector: String(formData.get("sector") ?? ""),
      contactName: String(formData.get("contactName") ?? ""),
      contactEmail: String(formData.get("contactEmail") ?? ""),
      sites: {
        create: {
          name: "Head office",
          employees: Number(formData.get("employees") ?? 1),
          isHeadOffice: true,
        },
      },
    },
  });

  const year = new Date().getFullYear();
  const seq = (await prisma.certificationCycle.count()) + 1;
  const cycle = await prisma.certificationCycle.create({
    data: {
      reference: `GRS-${year}-${String(seq).padStart(4, "0")}`,
      organizationId: org.id,
      ownerId: actor.id,
      source: String(formData.get("source") ?? ""),
      estimatedValue: Number(formData.get("estimatedValue") ?? 0),
      schemes: JSON.stringify(formData.getAll("standards").map((s) => ({ scheme: String(s) }))),
    },
  });
  await log(cycle.id, "Lead created", "", "LEAD");
  redirect(`/cycles/${cycle.id}`);
}
