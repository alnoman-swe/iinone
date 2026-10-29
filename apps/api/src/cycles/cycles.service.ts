import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { applicationToCycle } from "@iinone/core/bridge";
import type { State } from "@iinone/core/domain";
import { numberHead } from "@iinone/core/invoice";
import { computeAudit, siteSample } from "@iinone/core/manday";
import { computeFees, type FeeInput } from "@iinone/core/manday/fees";
import type { AuditInput, AuditStage } from "@iinone/core/manday/types";
import { clientMayEditForm, isStaff, ownsCycle } from "@iinone/core/portal";
import { expiryOf } from "@iinone/core/schedule";
import { APPLICATION_KEY, check } from "@iinone/core/workflow";
import type { Actor } from "../auth/auth.guard.js";
import { ClientsService, type SiteInput } from "../clients/clients.service.js";
import { InvoicesService } from "../invoices/invoices.service.js";
import { LeadsService, type LeadInput } from "../leads/leads.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";

/**
 * The certification cycle: lead to certificate. Every transition goes through
 * the guards in @iinone/core/workflow, and every write is attributed in the
 * audit log, because ISO 17021-1 wants to know who did what, and when.
 */

const WORKFLOW_INCLUDE = {
  forms: true,
  aprs: true,
  proposals: true,
  auditEvents: { include: { team: true, findings: true } },
  reviews: true,
  risks: true,
  certificate: true,
} as const;

const SCHEME_ABBREV: Record<string, string> = {
  ISO9001: "QM",
  ISO14001: "EM",
  ISO45001: "OH",
  ISO22000: "FS",
  ISO27001: "IS",
  ISO20000: "TS",
};

const formKey = (cycleId: string, templateKey: string, scope: string) => ({
  cycleId_templateKey_scope: { cycleId, templateKey, scope },
});

@Injectable()
export class CyclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly invoicing: InvoicesService,
    private readonly leads: LeadsService,
    private readonly clients: ClientsService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  private log(db: ScopedPrisma, actor: Actor, cycleId: string | null, action: string, fromState = "", toState = "", detail = "") {
    return db.auditLog.create({ data: { cycleId, actorId: actor.id, action, fromState, toState, detail } });
  }

  // ------------------------------------------------------------------ reads

  /** The record header: the cycle with everything the workflow guards read. */
  header(actor: Actor, id: string) {
    return this.db(actor).certificationCycle.findUniqueOrThrow({
      where: { id },
      include: {
        ...WORKFLOW_INCLUDE,
        organization: true,
        owner: true,
        auditLogs: { where: { toState: { not: "" } }, select: { toState: true, at: true } },
      },
    });
  }

  async overview(actor: Actor, id: string) {
    const db = this.db(actor);
    const [cycle, invoices] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          risks: { orderBy: { createdAt: "asc" } },
          reviews: { include: { reviewer: true }, orderBy: { createdAt: "asc" } },
          auditLogs: { include: { actor: true }, orderBy: { at: "desc" }, take: 25 },
        },
      }),
      this.invoicing.rows(db, { cycleId: id }),
    ]);
    // Money is surfaced, never enforced: no transition is refused because of it.
    return { cycle, overdue: invoices.filter((r) => r.status === "OVERDUE") };
  }

  async apr(actor: Actor, id: string) {
    const db = this.db(actor);
    const [cycle, body, tables] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          aprs: { include: { approvedBy: true }, orderBy: { version: "desc" } },
          forms: { where: { templateKey: APPLICATION_KEY, scope: "" } },
        },
      }),
      this.settings.body(db),
      this.settings.tables(db),
    ]);
    return { cycle, body, tables };
  }

  async audits(actor: Actor, id: string) {
    const db = this.db(actor);
    const [cycle, auditors, reportTemplates] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          auditEvents: {
            orderBy: { createdAt: "asc" },
            include: { team: { include: { user: true } }, findings: { orderBy: { reference: "asc" } } },
          },
          reviews: true,
          risks: true,
          forms: true,
          aprs: true,
          proposals: true,
          certificate: true,
        },
      }),
      db.user.findMany({ orderBy: { name: "asc" } }),
      // The documents each visit owes. One report per audit, never one per cycle.
      db.formTemplate.findMany({ where: { archived: false, category: "AUDIT" }, orderBy: { name: "asc" } }),
    ]);
    return { cycle, auditors, reportTemplates };
  }

  async certificate(actor: Actor, id: string) {
    const db = this.db(actor);
    const [issuer, cycle] = await Promise.all([
      this.settings.issuer(db),
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          certificate: true,
          auditEvents: true,
          reviews: { where: { type: "DECISION" }, include: { reviewer: true }, orderBy: { createdAt: "desc" }, take: 1 },
        },
      }),
    ]);
    return { issuer, cycle };
  }

  async proposal(actor: Actor, id: string) {
    const db = this.db(actor);
    const [issuer, cycle] = await Promise.all([
      this.settings.issuer(db),
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          proposals: { include: { apr: true }, orderBy: { version: "desc" } },
          aprs: { where: { status: "APPROVED" }, orderBy: { version: "desc" }, take: 1 },
        },
      }),
    ]);
    return { issuer, cycle };
  }

  async documents(actor: Actor, id: string) {
    const db = this.db(actor);
    const [cycle, templates] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          forms: true,
          auditEvents: { orderBy: { createdAt: "asc" }, include: { findings: { select: { id: true, reference: true } } } },
          files: {
            select: { id: true, name: true, size: true, category: true, findingId: true, note: true, uploadedByName: true, createdAt: true },
            orderBy: { createdAt: "desc" },
          },
        },
      }),
      db.formTemplate.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
    ]);
    return { cycle, templates };
  }

  async document(actor: Actor, id: string, key: string, scope: string) {
    const db = this.db(actor);
    const [cycle, template, issuer] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          organization: { include: { sites: true } },
          forms: { where: { templateKey: key, scope } },
          // An empty scope matches no visit, which is exactly right for a cycle document.
          auditEvents: { where: { id: scope }, include: { team: { include: { user: true } } } },
        },
      }),
      db.formTemplate.findFirstOrThrow({ where: { key } }),
      this.settings.issuer(db),
    ]);
    return { cycle, template, issuer };
  }

  // -------------------------------------------------------------- lifecycle

  async create(actor: Actor, input: Omit<LeadInput, "ownerId" | "actorId">) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException("A lead needs an organisation name.");
    const { cycle } = await this.leads.createLead(this.db(actor), { ...input, name, ownerId: actor.id, actorId: actor.id });
    return { id: cycle.id };
  }

  private async issueCertificate(db: ScopedPrisma, cycleId: string) {
    const [cycle, billing] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } }),
      this.settings.billing(db),
    ]);
    const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
    const abbrev = SCHEME_ABBREV[schemes[0]?.scheme] ?? "MS";
    const issueDate = new Date();
    const seq = (await db.certificate.count()) + 1;
    // The same stem as the invoice series: one prefix in settings, both registers.
    const head = numberHead(billing.prefix, "CERT");
    await db.certificate.create({
      data: {
        cycleId,
        number: `${head}/${abbrev}/${issueDate.getFullYear()}/${String(seq).padStart(4, "0")}`,
        schemes: schemes.map((s) => s.scheme).join(","),
        scope: cycle.scopeStatement,
        issueDate,
        expiryDate: expiryOf(issueDate),
      },
    });
    await db.certificationCycle.update({
      where: { id: cycleId },
      data: { decisionDate: issueDate, expiryDate: expiryOf(issueDate) },
    });
  }

  /** The one way a cycle changes state: through the workflow's guards. */
  async transition(actor: Actor, cycleId: string, to: State) {
    const db = this.db(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, include: WORKFLOW_INCLUDE });
    const blocked = check({ cycle, actor }, to);
    if (blocked) throw new BadRequestException(blocked);

    await db.certificationCycle.update({ where: { id: cycleId }, data: { state: to } });
    await this.log(db, actor, cycleId, `Moved to ${to}`, cycle.state, to);

    if (to === "CERTIFIED") {
      if (!cycle.certificate) {
        await this.issueCertificate(db, cycleId);
      } else if (cycle.state === "RECERTIFICATION") {
        // Granting recertification starts a fresh three-year cycle: new decision
        // date, new expiry, certificate reissued as the next version.
        const decisionDate = new Date();
        const expiryDate = expiryOf(decisionDate);
        await db.certificate.updateMany({
          where: { cycleId },
          data: { status: "ACTIVE", issueDate: decisionDate, expiryDate, version: { increment: 1 } },
        });
        await db.certificationCycle.update({ where: { id: cycleId }, data: { decisionDate, expiryDate } });
      } else if (cycle.state === "SUSPENDED") {
        await db.certificate.updateMany({ where: { cycleId }, data: { status: "ACTIVE" } });
      }
    }
    if (to === "SUSPENDED" || to === "WITHDRAWN")
      await db.certificate.updateMany({ where: { cycleId }, data: { status: to } });
  }

  // -------------------------------------------------------------- documents

  /**
   * Staff, or the owning client on the application form alone, and only while
   * it is still open. The one write entry point staff and clients share.
   */
  private async formAccess(db: ScopedPrisma, actor: Actor, cycleId: string, templateKey: string, scope: string) {
    if (isStaff(actor.roles)) return;
    if (!clientMayEditForm(templateKey) || scope !== "") throw new ForbiddenException();
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { organizationId: true } });
    if (!ownsCycle(actor, cycle)) throw new ForbiddenException();
    const record = await db.formRecord.findUnique({ where: formKey(cycleId, templateKey, scope), select: { submittedAt: true } });
    if (record?.submittedAt)
      throw new BadRequestException("Your application has been submitted and can no longer be edited.");
  }

  /** `scope` is "" for a cycle-level document and an audit visit id for a per-visit one. */
  async saveForm(actor: Actor, cycleId: string, templateKey: string, data: Record<string, unknown>, scope = "") {
    const db = this.db(actor);
    await this.formAccess(db, actor, cycleId, templateKey, scope);
    const template = await db.formTemplate.findFirstOrThrow({ where: { key: templateKey } });
    await db.formRecord.upsert({
      where: formKey(cycleId, templateKey, scope),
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
  }

  /**
   * Submission freezes the record: the template as it stood is snapshotted and
   * the signatory named. The application also tells the cycle what it learned
   * and moves it to review.
   */
  async submitForm(actor: Actor, cycleId: string, templateKey: string, scope = "") {
    const db = this.db(actor);
    await this.formAccess(db, actor, cycleId, templateKey, scope);
    const [template, record] = await Promise.all([
      db.formTemplate.findFirstOrThrow({ where: { key: templateKey } }),
      db.formRecord.findUniqueOrThrow({ where: formKey(cycleId, templateKey, scope) }),
    ]);
    await db.formRecord.update({
      where: { id: record.id },
      data: { submittedAt: new Date(), submittedBy: actor.name, templateVersion: template.version, schemaSnapshot: template.schema },
    });
    const visit = scope ? await db.auditEvent.findUnique({ where: { id: scope }, select: { type: true } }) : null;
    await this.log(db, actor, cycleId, `${template.name} submitted`, "", "", visit ? `${visit.type} visit` : "");

    if (templateKey === APPLICATION_KEY) {
      const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
      const patch = applicationToCycle(JSON.parse(record.data), cycle);
      if (Object.keys(patch).length > 0) {
        await db.certificationCycle.update({ where: { id: cycleId }, data: patch });
        await this.log(db, actor, cycleId, "Scope and standards taken from the application");
      }
      await this.transition(actor, cycleId, "APPLICATION_REVIEW");
    }
  }

  /** Reopening unfreezes: the draft follows the live template again. */
  async reopenForm(actor: Actor, cycleId: string, templateKey: string, scope = "") {
    const db = this.db(actor);
    await db.formRecord.update({
      where: formKey(cycleId, templateKey, scope),
      data: { submittedAt: null, submittedBy: "", schemaSnapshot: "" },
    });
    await this.log(db, actor, cycleId, `${templateKey} reopened for editing`);
  }

  // --------------------------------------------------- programme & proposal

  async saveApr(actor: Actor, cycleId: string, clientInput: AuditInput, feeInput: FeeInput) {
    const db = this.db(actor);
    // Resolved here rather than trusted from the browser: the derivation frozen
    // is the auditable one, so it comes from this body's configured tables and
    // the organisation's actual sites.
    const [tables, cycle] = await Promise.all([
      this.settings.tables(db),
      db.certificationCycle.findUniqueOrThrow({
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
    const last = await db.apr.findFirst({ where: { cycleId }, orderBy: { version: "desc" } });
    const payload = { input: JSON.stringify(input), derivation: JSON.stringify(derivation), feeInput: JSON.stringify(feeInput) };

    // An approved APR is frozen. Editing it opens the next version instead.
    if (last && last.status === "DRAFT") {
      await db.apr.update({ where: { id: last.id }, data: payload });
    } else {
      const version = (last?.version ?? 0) + 1;
      await db.apr.create({ data: { cycleId, version, ...payload } });
      await this.log(db, actor, cycleId, `APR v${version} drafted`);
    }
  }

  async approveApr(actor: Actor, aprId: string) {
    if (!actor.roles.includes("SCHEME_MANAGER"))
      throw new BadRequestException("Only the Scheme Manager may approve an audit programme.");
    const db = this.db(actor);
    const draft = await db.apr.findUniqueOrThrow({ where: { id: aprId } });
    if (draft.status !== "DRAFT") throw new BadRequestException("This version has already been approved.");
    const derivation = JSON.parse(draft.derivation) as { initial: number };
    if (!(derivation.initial > 0))
      throw new BadRequestException("The programme has no standards in scope, so there is nothing to approve.");
    const apr = await db.apr.update({
      where: { id: aprId },
      data: { status: "APPROVED", approvedById: actor.id, approvedAt: new Date() },
    });
    await this.log(db, actor, apr.cycleId, `APR v${apr.version} approved`);
    return { cycleId: apr.cycleId };
  }

  async createProposal(actor: Actor, cycleId: string) {
    const db = this.db(actor);
    const apr = await db.apr.findFirst({ where: { cycleId, status: "APPROVED" }, orderBy: { version: "desc" } });
    if (!apr) throw new BadRequestException("Approve an audit programme before issuing a proposal.");
    const fees = computeFees(JSON.parse(apr.derivation), JSON.parse(apr.feeInput));
    const last = await db.proposal.findFirst({ where: { cycleId }, orderBy: { version: "desc" } });
    const proposal = await db.proposal.create({
      data: {
        cycleId,
        aprId: apr.id,
        version: (last?.version ?? 0) + 1,
        currency: fees.currency,
        total: fees.total,
        validUntil: new Date(Date.now() + 60 * 86_400_000),
      },
    });
    await this.log(db, actor, cycleId, `Proposal v${proposal.version} drafted`);
  }

  async setProposalStatus(actor: Actor, proposalId: string, status: string) {
    const db = this.db(actor);
    const proposal = await db.proposal.update({
      where: { id: proposalId },
      data: {
        status,
        sentAt: status === "SENT" ? new Date() : undefined,
        decidedAt: status === "ACCEPTED" || status === "DECLINED" ? new Date() : undefined,
      },
    });
    await this.log(db, actor, proposal.cycleId, `Proposal v${proposal.version} ${status.toLowerCase()}`);
    // Accepting a quote is when the money becomes real: the agreed schedule
    // turns into draft invoices, ready for an administrator to check and issue.
    if (status === "ACCEPTED") {
      const generated = await this.invoicing.generateFromAcceptedProposal(db, proposal.cycleId);
      if ("created" in generated && (generated.created ?? 0) > 0)
        await this.log(db, actor, proposal.cycleId, `${generated.created} invoice(s) drafted from the accepted proposal`);
    }
    return { cycleId: proposal.cycleId };
  }

  async addRisk(
    actor: Actor,
    cycleId: string,
    input: { category?: string; description?: string; likelihood?: number; impact?: number; treatment?: string },
  ) {
    const db = this.db(actor);
    await db.risk.create({
      data: {
        cycleId,
        category: input.category ?? "IMPARTIALITY",
        description: input.description ?? "",
        likelihood: input.likelihood ?? 1,
        impact: input.impact ?? 1,
        treatment: input.treatment ?? "",
      },
    });
    await this.log(db, actor, cycleId, "Impartiality risk recorded");
  }

  // ----------------------------------------------------------------- audits

  async planAudit(actor: Actor, cycleId: string, type: string) {
    const db = this.db(actor);
    const [apr, cycle] = await Promise.all([
      db.apr.findFirst({ where: { cycleId, status: "APPROVED" }, orderBy: { version: "desc" } }),
      db.certificationCycle.findUniqueOrThrow({
        where: { id: cycleId },
        include: { organization: { include: { sites: true } }, auditEvents: true },
      }),
    ]);
    const stages = apr ? JSON.parse(apr.derivation).stages : null;

    // Single-site clients get their one site; multi-site clients the head office
    // plus a rotated √x sample, so the whole estate is seen across the cycle.
    const seen = cycle.auditEvents.flatMap((a) => a.sampledSiteIds.split(",").filter(Boolean));
    const stage = type === "SPECIAL" ? "STAGE2" : (type as AuditStage);
    const sample = siteSample(cycle.organization.sites, stage, seen);

    await db.auditEvent.create({
      data: { cycleId, type, mandays: stages?.[type] ?? 0, sampledSiteIds: sample.map((x) => x.id).join(",") },
    });
    await this.log(
      db,
      actor,
      cycleId,
      `${type} audit planned`,
      "",
      "",
      sample.length > 1 ? `Sites sampled: ${sample.map((x) => x.name).join(", ")}` : "",
    );
  }

  /** Sites are editable up to the point an APR is approved; the rules are the client file's. */
  async addSite(actor: Actor, cycleId: string, input: SiteInput) {
    const db = this.db(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
    const site = await this.clients.addSite(db, cycle.organizationId, input);
    await this.log(db, actor, cycleId, `Site added: ${site.name}`);
  }

  async removeSite(actor: Actor, cycleId: string, siteId: string) {
    const db = this.db(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
    const site = await this.clients.removeSite(db, cycle.organizationId, siteId);
    await this.log(db, actor, cycleId, `Site removed: ${site.name}`);
  }

  async assignTeamMember(actor: Actor, auditEventId: string, userId: string, role = "AUDITOR") {
    const db = this.db(actor);
    const { cycleId } = await db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId }, select: { cycleId: true } });
    // A foreign user id fails here: the scoped read cannot see it.
    await db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true } });
    await this.settings.assertNoConflict(db, userId, cycleId);
    await db.auditEvent.update({ where: { id: auditEventId }, data: { team: { create: { userId, role } } } });
    return { cycleId };
  }

  async removeTeamMember(actor: Actor, memberId: string) {
    const member = await this.db(actor).auditTeamMember.delete({ where: { id: memberId }, include: { auditEvent: true } });
    return { cycleId: member.auditEvent.cycleId };
  }

  async completeAudit(
    actor: Actor,
    auditEventId: string,
    input: { actualStart?: string; actualEnd?: string; conclusion?: string; recommendation?: string },
  ) {
    const db = this.db(actor);
    const event = await db.auditEvent.update({
      where: { id: auditEventId },
      data: {
        status: "COMPLETE",
        actualStart: new Date(input.actualStart || Date.now()),
        actualEnd: new Date(input.actualEnd || Date.now()),
        conclusion: input.conclusion ?? "",
        recommendation: input.recommendation ?? "",
      },
    });
    await this.log(db, actor, event.cycleId, `${event.type} audit reported complete`);
    return { cycleId: event.cycleId };
  }

  async addFinding(
    actor: Actor,
    auditEventId: string,
    input: { type?: string; clause?: string; description?: string; evidence?: string },
  ) {
    const db = this.db(actor);
    const type = input.type ?? "MINOR";
    const [count, event] = await Promise.all([
      db.finding.count({ where: { auditEventId } }),
      db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId } }),
    ]);
    const prefix = { STAGE1: "S1", STAGE2: "S2", RECERTIFICATION: "RC" }[event.type] ?? "SV";
    await db.finding.create({
      data: {
        auditEventId,
        reference: `${prefix}-${String(count + 1).padStart(2, "0")}`,
        clause: input.clause ?? "",
        type,
        description: input.description ?? "",
        evidence: input.evidence ?? "",
        dueDate: type === "OFI" ? null : new Date(Date.now() + (type === "MAJOR" ? 60 : 90) * 86_400_000),
      },
    });
    await this.log(db, actor, event.cycleId, `${type} finding raised on ${event.type}`);
    return { cycleId: event.cycleId };
  }

  async updateFinding(
    actor: Actor,
    findingId: string,
    input: { status?: string; correction?: string; rootCause?: string; correctiveAction?: string },
  ) {
    const db = this.db(actor);
    const status = input.status ?? "OPEN";
    const finding = await db.finding.update({
      where: { id: findingId },
      data: {
        status,
        correction: input.correction ?? "",
        rootCause: input.rootCause ?? "",
        correctiveAction: input.correctiveAction ?? "",
        closedAt: status === "CLOSED" ? new Date() : null,
      },
      include: { auditEvent: true },
    });
    await this.log(db, actor, finding.auditEvent.cycleId, `Finding ${finding.reference} moved to ${status}`);
    return { cycleId: finding.auditEvent.cycleId };
  }

  async recordReview(
    actor: Actor,
    cycleId: string,
    input: { type?: string; outcome?: string; comments?: string; auditEventId?: string },
  ) {
    const db = this.db(actor);
    const type = input.type ?? "APPLICATION";
    await this.settings.assertNoConflict(db, actor.id, cycleId);
    await db.review.create({
      data: {
        cycleId,
        auditEventId: input.auditEventId || null,
        type,
        outcome: input.outcome ?? "APPROVED",
        reviewerId: actor.id,
        comments: input.comments ?? "",
        completedAt: new Date(),
      },
    });
    await this.log(db, actor, cycleId, `${type} review recorded by ${actor.name}`);
  }
}

