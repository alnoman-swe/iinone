"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { log } from "@/lib/audit-log";
import { requireFormAccess, requireStaff } from "@/lib/portal-server";
import { refreshCycle } from "@/lib/refresh";
import { APPLICATION_KEY, check, type Ctx, type WorkflowCycle } from "@/lib/workflow";
import { emptySchema, hasErrors, lintSchema, slug, type FormSchema } from "@/lib/forms";
import { applicationToCycle } from "@/lib/bridge";
import type { State } from "@/lib/domain";
import { computeAudit, siteSample } from "@/lib/manday";
import { computeFees, type FeeInput } from "@/lib/manday/fees";
import type { AuditInput, AuditStage } from "@/lib/manday/types";
import { expiryOf } from "@/lib/schedule";
import { generateFromAcceptedProposal } from "@/lib/invoicing-server";
import { assertNoConflict, billingSettings, currentTables } from "@/lib/settings-server";
import { numberHead } from "@/lib/invoice";
import { createLead } from "@/lib/lead-server";
import { addSiteFor, removeSiteById } from "@/lib/site-server";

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

/** Both surfaces. See `refreshCycle` — the client portal reads these records too. */
const refresh = refreshCycle;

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
  const [cycle, billing] = await Promise.all([
    prisma.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } }),
    billingSettings(),
  ]);
  const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
  const abbrev = SCHEME_ABBREV[schemes[0]?.scheme] ?? "MS";
  const issueDate = new Date();
  const seq = (await prisma.certificate.count()) + 1;
  // The same stem as the invoice series: one prefix in settings, both registers.
  const head = numberHead(billing.prefix, "CERT");

  await prisma.certificate.create({
    data: {
      cycleId,
      number: `${head}/${abbrev}/${issueDate.getFullYear()}/${String(seq).padStart(4, "0")}`,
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

  if (to === "CERTIFIED") {
    if (!cycle.certificate) {
      await issueCertificate(cycleId);
    } else if (cycle.state === "RECERTIFICATION") {
      // Granting recertification starts a fresh three-year cycle: new decision
      // date, new expiry, certificate reissued as the next version.
      const decisionDate = new Date();
      const expiryDate = expiryOf(decisionDate);
      await prisma.certificate.updateMany({
        where: { cycleId },
        data: { status: "ACTIVE", issueDate: decisionDate, expiryDate, version: { increment: 1 } },
      });
      await prisma.certificationCycle.update({
        where: { id: cycleId },
        data: { decisionDate, expiryDate },
      });
    } else if (cycle.state === "SUSPENDED") {
      await prisma.certificate.updateMany({ where: { cycleId }, data: { status: "ACTIVE" } });
    }
  }
  if (to === "SUSPENDED" || to === "WITHDRAWN") {
    await prisma.certificate.updateMany({ where: { cycleId }, data: { status: to } });
  }

  refresh(cycleId);
  return { ok: true };
}

// ------------------------------------------------------------ sales pipeline

const canSell = (roles: string[]) => roles.includes("SALES") || roles.includes("ADMIN");

/**
 * Moving a card is a commercial act, but when the column maps to a lifecycle
 * state it drives the real transition through the same guards as everything
 * else. A blocked transition leaves the card where it was and says why.
 */
export async function moveLead(cycleId: string, stageId: string) {
  await requireStaff();
  const actor = await currentActor();
  if (!canSell(actor.roles)) {
    return { error: "Only Business Development or an administrator can move leads." };
  }

  const [stage, cycle] = await Promise.all([
    prisma.pipelineStage.findUniqueOrThrow({ where: { id: stageId } }),
    prisma.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } }),
  ]);
  if (cycle.stageId === stageId) return { ok: true };

  if (stage.mapsToState && stage.mapsToState !== cycle.state) {
    const result = await moveCycle(cycleId, stage.mapsToState as State);
    if ("error" in result && result.error) return result;
  }

  await prisma.certificationCycle.update({
    where: { id: cycleId },
    data: { stageId, stageEnteredAt: new Date() },
  });
  await log(cycleId, `Moved to ${stage.name} on the sales board`);

  revalidatePath("/pipeline");
  refresh(cycleId);
  return { ok: true };
}

export async function updateLead(cycleId: string, _prev: unknown, formData: FormData) {
  await requireStaff();
  const actor = await currentActor();
  if (!canSell(actor.roles)) {
    return { error: "Only Business Development or an administrator can edit leads." };
  }

  const nextActionAt = String(formData.get("nextActionAt") ?? "");
  const cycle = await prisma.certificationCycle.update({
    where: { id: cycleId },
    data: {
      ownerId: String(formData.get("ownerId") ?? "") || null,
      estimatedValue: Number(formData.get("estimatedValue") ?? 0),
      source: String(formData.get("source") ?? ""),
      nextAction: String(formData.get("nextAction") ?? ""),
      nextActionAt: nextActionAt ? new Date(nextActionAt) : null,
      lostReason: String(formData.get("lostReason") ?? ""),
      scopeStatement: String(formData.get("scopeStatement") ?? ""),
      schemes: JSON.stringify(formData.getAll("standards").map((s) => ({ scheme: String(s) }))),
    },
  });

  await prisma.organization.update({
    where: { id: cycle.organizationId },
    data: {
      contactName: String(formData.get("contactName") ?? ""),
      contactEmail: String(formData.get("contactEmail") ?? ""),
      contactPhone: String(formData.get("contactPhone") ?? ""),
    },
  });

  await log(cycleId, "Lead details updated");
  revalidatePath("/pipeline");
  refresh(cycleId);
  return { saved: new Date().toISOString() };
}

/** The column fields, read once so create and update cannot drift apart. */
function stageFields(formData: FormData) {
  return {
    name: String(formData.get("name") ?? "").trim() || "Untitled",
    probability: Math.min(100, Math.max(0, Number(formData.get("probability") ?? 0))),
    pen: String(formData.get("pen") ?? "blue"),
    kind: String(formData.get("kind") ?? "OPEN"),
    mapsToState: String(formData.get("mapsToState") ?? ""),
    wipLimit: Math.max(0, Number(formData.get("wipLimit") ?? 0)),
    staleAfter: Math.max(0, Number(formData.get("staleAfter") ?? 0)),
    guidance: String(formData.get("guidance") ?? ""),
  };
}

export async function createStage(_prev: unknown, formData: FormData) {
  await requireStaff();
  const last = await prisma.pipelineStage.findFirst({ orderBy: { order: "desc" } });
  const stage = await prisma.pipelineStage.create({
    data: { ...stageFields(formData), order: (last?.order ?? 0) + 1 },
  });
  revalidatePath("/pipeline", "layout");
  return { created: stage.id };
}

export async function updateStage(id: string, _prev: unknown, formData: FormData) {
  await requireStaff();
  await prisma.pipelineStage.update({ where: { id }, data: stageFields(formData) });
  revalidatePath("/pipeline", "layout");
  return { saved: new Date().toISOString() };
}

/** Swaps order with the neighbour, so the board never has duplicate positions. */
export async function reorderStage(id: string, direction: "up" | "down") {
  await requireStaff();
  const stages = await prisma.pipelineStage.findMany({
    where: { archived: false },
    orderBy: { order: "asc" },
  });
  const i = stages.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= stages.length) return;

  await prisma.$transaction([
    prisma.pipelineStage.update({ where: { id: stages[i].id }, data: { order: stages[j].order } }),
    prisma.pipelineStage.update({ where: { id: stages[j].id }, data: { order: stages[i].order } }),
  ]);
  revalidatePath("/pipeline", "layout");
}

export async function archiveStage(id: string) {
  await requireStaff();
  const held = await prisma.certificationCycle.count({ where: { stageId: id } });
  if (held > 0) {
    return { error: `${held} lead(s) sit in this column. Move them out before removing it.` };
  }
  const remaining = await prisma.pipelineStage.count({ where: { archived: false } });
  if (remaining <= 1) return { error: "The board needs at least one column." };

  await prisma.pipelineStage.update({ where: { id }, data: { archived: true } });
  revalidatePath("/pipeline", "layout");
  return { ok: true };
}

/**
 * `scope` is "" for a cycle-level document and an audit visit id for a
 * per-visit one (the audit report). Every form action takes it, so one cycle
 * carries one report per audit rather than one per certificate.
 */
export async function saveForm(
  cycleId: string,
  templateKey: string,
  data: Record<string, unknown>,
  scope = "",
) {
  await requireFormAccess(cycleId, templateKey, scope);
  const template = await prisma.formTemplate.findUniqueOrThrow({ where: { key: templateKey } });
  await prisma.formRecord.upsert({
    where: { cycleId_templateKey_scope: { cycleId, templateKey, scope } },
    create: {
      cycleId,
      templateKey,
      scope,
      templateVersion: template.version,
      title: template.name,
      data: JSON.stringify(data),
    },
    update: { data: JSON.stringify(data) },
  });
  refresh(cycleId);
}

/**
 * Submission freezes the record: the template as it stood is snapshotted so
 * the document keeps rendering as it was signed, and the signatory is named.
 * The application additionally tells the cycle what it learned.
 */
export async function submitForm(cycleId: string, templateKey: string, scope = "") {
  const actor = await requireFormAccess(cycleId, templateKey, scope);
  const [template, record] = await Promise.all([
    prisma.formTemplate.findUniqueOrThrow({ where: { key: templateKey } }),
    prisma.formRecord.findUniqueOrThrow({
      where: { cycleId_templateKey_scope: { cycleId, templateKey, scope } },
    }),
  ]);
  await prisma.formRecord.update({
    where: { id: record.id },
    data: {
      submittedAt: new Date(),
      submittedBy: actor.name,
      templateVersion: template.version,
      schemaSnapshot: template.schema,
    },
  });
  const visit = scope
    ? await prisma.auditEvent.findUnique({ where: { id: scope }, select: { type: true } })
    : null;
  await log(cycleId, `${template.name} submitted`, "", "", visit ? `${visit.type} visit` : "");

  if (templateKey === APPLICATION_KEY) {
    const cycle = await prisma.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
    const patch = applicationToCycle(JSON.parse(record.data), cycle);
    if (Object.keys(patch).length > 0) {
      await prisma.certificationCycle.update({ where: { id: cycleId }, data: patch });
      await log(cycleId, "Scope and standards taken from the application");
    }
    return moveCycle(cycleId, "APPLICATION_REVIEW");
  }
  refresh(cycleId);
  return { ok: true };
}

/** Reopening unfreezes: the draft follows the live template again. */
export async function reopenForm(cycleId: string, templateKey: string, scope = "") {
  await requireStaff();
  await prisma.formRecord.update({
    where: { cycleId_templateKey_scope: { cycleId, templateKey, scope } },
    data: { submittedAt: null, submittedBy: "", schemaSnapshot: "" },
  });
  await log(cycleId, `${templateKey} reopened for editing`);
  refresh(cycleId);
}

export async function startForm(cycleId: string, templateKey: string, scope = "") {
  await requireStaff();
  await saveForm(cycleId, templateKey, {}, scope);
  redirect(`/cycles/${cycleId}/documents/${templateKey}${scope ? `?visit=${scope}` : ""}`);
}

// ------------------------------------------------------------- form templates

export async function saveTemplate(key: string, schema: FormSchema, name: string) {
  await requireStaff();
  // The builder lints as you type; this is the same check at the trust boundary.
  const issues = lintSchema(schema);
  if (hasErrors(issues)) {
    return { error: issues.filter((i) => i.level === "error").map((i) => i.message).join(" ") };
  }
  await prisma.formTemplate.update({
    where: { key },
    data: { schema: JSON.stringify(schema), name, version: schema.version },
  });
  await log(null, `Template “${name}” published as v${schema.version}`);
  revalidatePath("/forms", "layout");
  revalidatePath("/cycles", "layout");
  return { ok: true };
}

export async function createTemplate(formData: FormData) {
  await requireStaff();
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
  await requireStaff();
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
  await requireStaff();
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

export async function saveApr(cycleId: string, clientInput: AuditInput, feeInput: FeeInput) {
  await requireStaff();
  // Resolved server-side rather than trusted from the client: the derivation
  // frozen here is the auditable one, so it has to be computed from the tables
  // this certification body has actually configured and from the sites the
  // organisation actually has — never from whatever a browser sent.
  const [tables, cycle] = await Promise.all([
    currentTables(),
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: { organization: { include: { sites: true } } },
    }),
  ]);
  const input: AuditInput = {
    ...clientInput,
    sites: cycle.organization.sites.map((s) => ({
      id: s.id,
      name: s.name,
      employees: s.employees,
      isHeadOffice: s.isHeadOffice,
      temporary: s.temporary,
    })),
  };
  const derivation = computeAudit(input, tables);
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
  await requireStaff();
  const actor = await currentActor();
  if (!actor.roles.includes("SCHEME_MANAGER")) {
    return { error: "Only the Scheme Manager may approve an audit programme." };
  }
  const draft = await prisma.apr.findUniqueOrThrow({ where: { id: aprId } });
  if (draft.status !== "DRAFT") return { error: "This version has already been approved." };
  const derivation = JSON.parse(draft.derivation) as { initial: number };
  if (!(derivation.initial > 0)) {
    return { error: "The programme has no standards in scope, so there is nothing to approve." };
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
  await requireStaff();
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
  await requireStaff();
  const proposal = await prisma.proposal.update({
    where: { id: proposalId },
    data: {
      status,
      sentAt: status === "SENT" ? new Date() : undefined,
      decidedAt: status === "ACCEPTED" || status === "DECLINED" ? new Date() : undefined,
    },
  });
  await log(proposal.cycleId, `Proposal v${proposal.version} ${status.toLowerCase()}`);

  // Accepting a quote is the moment the money becomes real: the agreed fee
  // schedule turns into draft invoices, one per year row, ready for an
  // administrator to check and issue. Idempotent, so re-accepting adds nothing.
  if (status === "ACCEPTED") {
    const generated = await generateFromAcceptedProposal(proposal.cycleId);
    if ((generated.created ?? 0) > 0) {
      await log(proposal.cycleId, `${generated.created} invoice(s) drafted from the accepted proposal`);
    }
    revalidatePath("/invoices");
  }

  refresh(proposal.cycleId);
}

export async function addRisk(cycleId: string, formData: FormData) {
  await requireStaff();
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
  await requireStaff();
  const [apr, cycle] = await Promise.all([
    prisma.apr.findFirst({
      where: { cycleId, status: "APPROVED" },
      orderBy: { version: "desc" },
    }),
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: { organization: { include: { sites: true } }, auditEvents: true },
    }),
  ]);
  const stages = apr ? JSON.parse(apr.derivation).stages : null;

  // Which sites this visit covers. Single-site clients get their one site;
  // multi-site clients get the head office plus a rotated √x sample, so the
  // whole estate is seen across the certification cycle.
  const seen = cycle.auditEvents.flatMap((a) => a.sampledSiteIds.split(",").filter(Boolean));
  const stage = type === "SPECIAL" ? "STAGE2" : (type as AuditStage);
  const sample = siteSample(cycle.organization.sites, stage, seen);

  await prisma.auditEvent.create({
    data: {
      cycleId,
      type,
      mandays: stages?.[type] ?? 0,
      sampledSiteIds: sample.map((x) => x.id).join(","),
    },
  });
  await log(
    cycleId,
    `${type} audit planned`,
    "",
    "",
    sample.length > 1 ? `Sites sampled: ${sample.map((x) => x.name).join(", ")}` : "",
  );
  refresh(cycleId);
}

// ------------------------------------------------------------------- sites

/**
 * Sites drive the manday calculation and the multi-site sample, so they are
 * editable right up to the point an APR is approved and frozen.
 */
export async function addSite(cycleId: string, formData: FormData) {
  await requireStaff();
  const cycle = await prisma.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });

  const site = await addSiteFor(cycle.organizationId, {
    name: String(formData.get("name") ?? ""),
    address: String(formData.get("address") ?? ""),
    employees: Number(formData.get("employees") ?? 0),
    kind: String(formData.get("kind") ?? "SATELLITE"),
    processes: String(formData.get("processes") ?? ""),
  });
  if (!site) return;

  await log(cycleId, `Site added: ${site.name}`);
  refresh(cycleId);
}

export async function removeSite(cycleId: string, siteId: string) {
  await requireStaff();
  // The last site can never go — `removeSiteById` holds that guard for every
  // screen, and returns null rather than deleting when it refuses.
  const site = await removeSiteById(siteId);
  if (!site) return;

  await log(cycleId, `Site removed: ${site.name}`);
  refresh(cycleId);
}

export async function assignTeamMember(auditEventId: string, formData: FormData) {
  await requireStaff();
  const userId = String(formData.get("userId"));

  const { cycleId } = await prisma.auditEvent.findUniqueOrThrow({
    where: { id: auditEventId },
    select: { cycleId: true },
  });
  await assertNoConflict(userId, cycleId);

  const event = await prisma.auditEvent.update({
    where: { id: auditEventId },
    data: {
      team: {
        create: {
          userId,
          role: String(formData.get("role") ?? "AUDITOR"),
        },
      },
    },
  });
  refresh(event.cycleId);
}

export async function removeTeamMember(memberId: string) {
  await requireStaff();
  const member = await prisma.auditTeamMember.delete({
    where: { id: memberId },
    include: { auditEvent: true },
  });
  refresh(member.auditEvent.cycleId);
}

export async function completeAudit(auditEventId: string, formData: FormData) {
  await requireStaff();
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
  await requireStaff();
  const type = String(formData.get("type") ?? "MINOR");
  const [count, event] = await Promise.all([
    prisma.finding.count({ where: { auditEventId } }),
    prisma.auditEvent.findUniqueOrThrow({ where: { id: auditEventId } }),
  ]);
  const prefix =
    { STAGE1: "S1", STAGE2: "S2", RECERTIFICATION: "RC" }[event.type] ?? "SV";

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
  await requireStaff();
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
  await requireStaff();
  const actor = await currentActor();
  const type = String(formData.get("type") ?? "APPLICATION");
  await assertNoConflict(actor.id, cycleId);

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
  await requireStaff();
  const actor = await currentActor();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  const nextActionAt = String(formData.get("nextActionAt") ?? "");
  const { cycle } = await createLead({
    name,
    country: String(formData.get("country") ?? ""),
    sector: String(formData.get("sector") ?? ""),
    contactName: String(formData.get("contactName") ?? ""),
    contactEmail: String(formData.get("contactEmail") ?? ""),
    contactPhone: String(formData.get("contactPhone") ?? ""),
    employees: Number(formData.get("employees") ?? 1),
    source: String(formData.get("source") ?? ""),
    estimatedValue: Number(formData.get("estimatedValue") ?? 0),
    standards: formData.getAll("standards").map(String),
    ownerId: actor.id,
    nextAction: String(formData.get("nextAction") ?? ""),
    nextActionAt: nextActionAt ? new Date(nextActionAt) : null,
    actorId: actor.id,
  });

  revalidatePath("/pipeline");
  revalidatePath("/clients");
  redirect(String(formData.get("returnTo") ?? `/cycles/${cycle.id}`));
}
