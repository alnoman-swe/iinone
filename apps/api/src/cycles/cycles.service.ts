import { createHash } from "node:crypto";
import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import { daySpan, dueNotice, whatsComing } from "@iinone/core/audit-reminders";
import { applicationToCycle } from "@iinone/core/bridge";
import { COVERING_ROLES, parseIafCodes, uncovered } from "@iinone/core/competence";
import { AUDIT_TYPES, parseRoles, SCHEME_NAMES, STATES, TEAM_ROLES, type State } from "@iinone/core/domain";
import { renderAuditNoticeEmail, renderAuditPlanEmail, renderExpiryEmail, renderHandoffEmail } from "@iinone/core/email-render";
import { numberHead } from "@iinone/core/invoice";
import { missingFields, type FormData, type FormSchema } from "@iinone/core/forms";
import { computeAudit, siteSample } from "@iinone/core/manday";
import { computeFees, type FeeInput } from "@iinone/core/manday/fees";
import type { AuditInput, AuditStage } from "@iinone/core/manday/types";
import { clientMayEditForm, isStaff, ownsCycle, sitesLocked } from "@iinone/core/portal";
import { issuerOf } from "@iinone/core/issuer";
import { signInUrl, verifyUrl } from "@iinone/core/routes";
import { addMonths, expiryOf, renewedExpiry } from "@iinone/core/schedule";
import { todayIn } from "@iinone/core/timezone";
import { APPLICATION_KEY, AUDIT_PLAN_KEY, check, findingCloseBlock, nextActors, planBlock, reviewBlock, TRANSITIONS, visitToPlan } from "@iinone/core/workflow";
import { need, type Actor } from "../auth/auth.guard.js";
import { ClientsService, type SiteInput } from "../clients/clients.service.js";
import { EmailService } from "../email/email.service.js";
import { InvoicesService } from "../invoices/invoices.service.js";
import { LeadsService, type LeadInput } from "../leads/leads.service.js";
import { PrismaService, type ScopedPrisma, type ScopedTx } from "../prisma/prisma.service.js";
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
  cases: { select: { kind: true, status: true } },
} as const;

const SCHEME_ABBREV: Record<string, string> = {
  ISO9001: "QM",
  ISO14001: "EM",
  ISO45001: "OH",
  ISO22000: "FS",
  ISO27001: "IS",
  ISO20000: "TS",
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Which proposal statuses may follow which. Anything else is a mistake, not a correction. */
const PROPOSAL_MOVES: Record<string, string[]> = { DRAFT: ["SENT"], SENT: ["ACCEPTED", "DECLINED"] };

const formKey = (cycleId: string, templateKey: string, scope: string) => ({
  cycleId_templateKey_scope: { cycleId, templateKey, scope },
});

@Injectable()
export class CyclesService {
  private readonly logger = new Logger("Cycles");

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly invoicing: InvoicesService,
    private readonly leads: LeadsService,
    private readonly clients: ClientsService,
    private readonly email: EmailService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  private log(db: ScopedTx, actor: Actor, cycleId: string | null, action: string, fromState = "", toState = "", detail = "") {
    return db.auditLog.create({ data: { cycleId, actorId: actor.id || null, action, fromState, toState, detail } });
  }

  /**
   * A frozen, hash-verified copy of a document as it left our hands. Live rows
   * may be reopened and edited later; this one never is, so "what did the
   * client actually receive" always has an answer. Versioned per cycle + type.
   */
  private async snapshot(db: ScopedTx, cycleId: string, type: string, title: string, payload: unknown) {
    const snapshot = JSON.stringify(payload);
    const version = (await db.document.count({ where: { cycleId, type } })) + 1;
    await db.document.create({ data: { cycleId, type, title, version, snapshot, hash: sha256(snapshot) } });
  }

  /** The record header: the cycle with everything the workflow guards read. */
  async header(actor: Actor, id: string) {
    const db = this.db(actor);
    const [cycle, staff] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id },
        include: {
          ...WORKFLOW_INCLUDE,
          organization: true,
          owner: true,
          auditLogs: { where: { toState: { not: "" } }, select: { toState: true, at: true } },
        },
      }),
      this.staff(db),
    ]);
    // Whose desk it is on, by name: a stage with a role nobody holds is a stuck file.
    const next = nextActors(cycle, staff);
    return { ...cycle, waitingOn: { roles: next.roles, people: next.people.map((p) => p.name) } };
  }

  /** Everyone on the body's side of the table, roles parsed. */
  private async staff(db: ScopedPrisma) {
    const users = await db.user.findMany({
      where: { organizationId: null },
      select: { id: true, name: true, email: true, roles: true },
      orderBy: { name: "asc" },
    });
    return users.map((u) => ({ ...u, roles: parseRoles(u.roles) }));
  }

  /**
   * Tells the people whose stage this now is, so a file does not sit until
   * somebody happens to open the work board. Those kept out by impartiality
   * are not asked, and neither is whoever made the move. Runs after the
   * transition has committed and never fails it.
   */
  private async handoff(actor: Actor, cycleId: string, to: State) {
    try {
      const db = this.db(actor);
      const body = await this.settings.body(db);
      if (!body.notifyStaff) return;
      const [cycle, staff] = await Promise.all([
        db.certificationCycle.findUniqueOrThrow({
          where: { id: cycleId },
          include: { ...WORKFLOW_INCLUDE, organization: { select: { name: true } } },
        }),
        this.staff(db),
      ]);
      const next = nextActors(cycle, staff);
      // A stage the client can move is waiting on the client, not on a colleague.
      if (next.roles.includes("CLIENT")) return;
      const people = next.people.filter((p) => p.id !== actor.id && p.email);
      if (people.length === 0) return;
      const issuer = issuerOf(body);
      const actions = TRANSITIONS[to].filter((t) => !t.destructive).map((t) => t.action);
      await Promise.all(
        people.map((p) =>
          this.email.send(actor.bodyId, {
            to: p.email,
            kind: "HANDOFF",
            message: renderHandoffEmail(
              {
                recipientName: p.name,
                clientName: cycle.organization.name,
                cycleReference: cycle.reference,
                stage: STATES[to],
                actions,
                movedBy: isStaff(actor.roles) ? actor.name : "",
                issuerName: issuer.name,
                issuerFooter: issuer.footer,
              },
              signInUrl(`/cycles/${cycleId}`),
            ),
          }),
        ),
      );
      await this.log(db, actor, cycleId, `Handed to ${people.map((p) => p.name).join(", ")}`, "", "", STATES[to]);
    } catch (e) {
      this.logger.error(`handoff ${cycleId}: ${(e as Error).message}`);
    }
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
          cases: {
            select: { id: true, reference: true, kind: true, status: true, subject: true, outcome: true, receivedAt: true },
            orderBy: { receivedAt: "desc" },
          },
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
            include: {
              team: { include: { user: true } },
              findings: { orderBy: { reference: "asc" } },
              days: { include: { site: { select: { name: true } } }, orderBy: { date: "asc" } },
            },
          },
          reviews: true,
          risks: true,
          forms: true,
          aprs: true,
          proposals: true,
          certificate: true,
        },
      }),
      db.user.findMany({
        where: { organizationId: null },
        orderBy: { name: "asc" },
        include: { allocations: { where: { withdrawnAt: null, function: "AUDIT" } } },
      }),
      // The documents each visit owes. One report per audit, never one per cycle.
      db.formTemplate.findMany({ where: { archived: false, category: "AUDIT" }, orderBy: { name: "asc" } }),
    ]);
    return { cycle, auditors, reportTemplates };
  }

  async certificate(actor: Actor, id: string) {
    const db = this.db(actor);
    const [body, cycle] = await Promise.all([
      this.settings.body(db),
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
    const link = cycle.certificate ? verifyUrl(body.slug, cycle.certificate.number) : "";
    return { issuer: issuerOf(body), cycle, verifyUrl: link };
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
          documents: {
            select: { id: true, type: true, title: true, version: true, hash: true, createdAt: true },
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
          auditEvents: {
            where: { id: scope },
            include: { team: { include: { user: true } }, days: { select: { date: true, siteId: true }, orderBy: { date: "asc" } } },
          },
        },
      }),
      db.formTemplate.findFirstOrThrow({ where: { key } }),
      this.settings.issuer(db),
    ]);
    return { cycle, template, issuer };
  }

  /** One snapshot with its payload, re-hashed so tampering in the database shows. */
  async snapshotOf(actor: Actor, cycleId: string, docId: string) {
    const doc = await this.db(actor).document.findFirstOrThrow({ where: { id: docId, cycleId } });
    return { ...doc, snapshot: JSON.parse(doc.snapshot) as unknown, verified: sha256(doc.snapshot) === doc.hash };
  }

  async create(actor: Actor, input: Omit<LeadInput, "ownerId" | "actorId">) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException("A lead needs an organisation name.");
    const { cycle } = await this.leads.createLead(this.db(actor), { ...input, name, ownerId: actor.id, actorId: actor.id });
    return { id: cycle.id };
  }

  private async issueCertificate(db: ScopedTx, cycleId: string, today: Date) {
    const [cycle, billing] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } }),
      this.settings.billing(db),
    ]);
    const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
    const abbrev = SCHEME_ABBREV[schemes[0]?.scheme] ?? "MS";
    // A calendar date: the office's today, so a decision at 01:00 in Dhaka is not dated yesterday.
    const issueDate = today;
    // The same stem as the invoice series: one prefix in settings, both registers.
    const head = numberHead(billing.prefix, "CERT");
    // From the highest number issued, not a row count, which collides once anything is deleted or imported.
    // ponytail: scans every certificate number; keep a counter column if the register grows to tens of thousands.
    const issued = await db.certificate.findMany({ select: { number: true } });
    const seq = Math.max(0, ...issued.map((c) => Number(c.number.split("/").pop()) || 0)) + 1;
    const certificate = await db.certificate.create({
      data: {
        cycleId,
        number: `${head}/${abbrev}/${issueDate.getUTCFullYear()}/${String(seq).padStart(4, "0")}`,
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
    await this.snapshot(db, cycleId, "CERTIFICATE", `Certificate ${certificate.number}`, certificate);
  }

  /** The one way a cycle changes state: through the workflow's guards. */
  async transition(actor: Actor, cycleId: string, to: State) {
    const db = this.db(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, include: WORKFLOW_INCLUDE });
    const blocked = check({ cycle, actor }, to);
    if (blocked) throw new BadRequestException(blocked);
    // ISO 17021-1 §9.6.5.3: a suspension not resolved in time ends in withdrawal or a reduced scope.
    // ponytail: fixed six months; make it a body setting if a body needs another limit.
    if (cycle.state === "SUSPENDED" && to === "CERTIFIED") {
      const since = await db.auditLog.findFirst({ where: { cycleId, toState: "SUSPENDED" }, orderBy: { at: "desc" }, select: { at: true } });
      if (since && addMonths(since.at, 6) < todayIn(actor.bodyZone))
        throw new BadRequestException("This certificate has been suspended for more than six months. Withdraw it, or reduce the scope, rather than lifting the suspension.");
    }
    // A declared relationship bars the decision itself, not only the review
    // recorded for it (ISO 17021-1 §5.2.2, §9.5); so does missing IAF competence.
    const move = TRANSITIONS[cycle.state as State]?.find((t) => t.to === to);
    const deciding = (r: string) => r === "DECISION_MAKER" || r === "TECHNICAL_REVIEWER";
    if (actor.id && move?.roles.some(deciding)) {
      await this.settings.assertNoConflict(db, actor.id, cycleId);
      if (move.roles.every(deciding)) await this.assertReviewCompetence(db, actor, cycleId);
    }

    // One transaction: the state, the certificate and the log land together or not
    // at all, so a failure can never leave a certified client with no certificate.
    for (let attempt = 1; ; attempt++) {
      try {
        await db.$transaction(async (tx) => {
          // Claimed against the state the guards read, so two clicks (or two people)
          // cannot both move the cycle, and the certificate is issued once.
          const { count } = await tx.certificationCycle.updateMany({ where: { id: cycleId, state: cycle.state }, data: { state: to } });
          if (count === 0)
            throw new BadRequestException("This cycle has just been moved by someone else. Refresh to see where it stands.");
          await this.certificateFollows(tx, cycle, to, todayIn(actor.bodyZone));
          await this.log(tx, actor, cycleId, `Moved to ${to}`, cycle.state, to);
          // The stage's own visit is opened with it: one click fewer, and no
          // surveillance can be closed on the strength of last year's audit.
          const owed = visitToPlan(cycle, to);
          if (owed) await this.planVisit(tx, actor, cycleId, owed);
        });
        break;
      } catch (e) {
        // Two decisions in the same instant read the same highest certificate number.
        // The loser's transaction rolled back whole; run it again and it takes the next one.
        if ((e as { code?: string }).code !== "P2002" || attempt === 3) throw e;
      }
    }
    await this.handoff(actor, cycleId, to);
  }

  /** What a transition does to the certificate: issue, reissue, reinstate, suspend or withdraw. */
  private async certificateFollows(
    db: ScopedTx,
    cycle: { id: string; state: string; schemes: string; scopeStatement: string; certificate: { expiryDate: Date } | null },
    to: State,
    today: Date,
  ) {
    const cycleId = cycle.id;
    if (to === "CERTIFIED") {
      if (!cycle.certificate) {
        await this.issueCertificate(db, cycleId, today);
      } else if (cycle.state === "RECERTIFICATION") {
        // Granting recertification starts a fresh three-year period: new decision
        // date, certificate reissued as the next version, expiry carried on. Scope
        // and standards are re-read, since recertification is where they change.
        const decisionDate = today;
        const expiryDate = renewedExpiry(cycle.certificate.expiryDate, decisionDate);
        const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
        await db.certificate.updateMany({
          where: { cycleId },
          data: {
            status: "ACTIVE",
            issueDate: decisionDate,
            expiryDate,
            version: { increment: 1 },
            // A blank on the cycle never blanks the certificate: undefined leaves the field as it was.
            schemes: schemes.map((s) => s.scheme).join(",") || undefined,
            scope: cycle.scopeStatement.trim() || undefined,
          },
        });
        await db.certificationCycle.update({ where: { id: cycleId }, data: { decisionDate, expiryDate } });
        const certificate = await db.certificate.findUniqueOrThrow({ where: { cycleId } });
        await this.snapshot(db, cycleId, "CERTIFICATE", `Certificate ${certificate.number} v${certificate.version}`, certificate);
      } else if (cycle.state === "SUSPENDED") {
        await db.certificate.updateMany({ where: { cycleId }, data: { status: "ACTIVE" } });
      }
    }
    // A lapsed certificate stays EXPIRED when suspended, so lifting cannot revive it.
    if (to === "SUSPENDED") await db.certificate.updateMany({ where: { cycleId, status: { not: "EXPIRED" } }, data: { status: to } });
    if (to === "WITHDRAWN") await db.certificate.updateMany({ where: { cycleId }, data: { status: to } });
  }

  /**
   * Staff, or the owning client on the application form alone, and only while
   * it is still open. The one write entry point staff and clients share.
   */
  private async formAccess(db: ScopedPrisma, actor: Actor, cycleId: string, templateKey: string, scope: string) {
    // Read first, for everyone: the scoped client confines reads to this body,
    // but a create takes whatever cycle id it is handed.
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { organizationId: true } });
    const staff = isStaff(actor.roles);
    if (!staff && (!clientMayEditForm(templateKey) || scope !== "" || !ownsCycle(actor, cycle))) throw new ForbiddenException();
    await this.visitOf(db, cycleId, scope);
    // Submitted is frozen for everyone: the live record must match its snapshot. Reopen to change it.
    const record = await db.formRecord.findUnique({ where: formKey(cycleId, templateKey, scope), select: { submittedAt: true } });
    if (record?.submittedAt)
      throw new BadRequestException(
        staff ? "This record has been submitted. Reopen it to make changes." : "Your application has been submitted and can no longer be edited.",
      );
  }

  /** A per-visit form's scope must be a visit of this cycle, not of another client's. */
  private async visitOf(db: ScopedPrisma, cycleId: string, scope: string) {
    if (!scope) return null;
    const visit = await db.auditEvent.findFirst({ where: { id: scope, cycleId } });
    if (!visit) throw new BadRequestException("That audit is not part of this certification cycle.");
    return visit;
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
    if (templateKey === APPLICATION_KEY) {
      const { state } = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { state: true } });
      // Before anything is frozen: a form locked on a file that never reached review helps nobody.
      if (state === "LEAD") throw new BadRequestException("This enquiry has not been opened as an application yet.");
    }
    const [template, record] = await Promise.all([
      db.formTemplate.findFirstOrThrow({ where: { key: templateKey } }),
      db.formRecord.findUniqueOrThrow({ where: formKey(cycleId, templateKey, scope) }),
    ]);
    // The browser checks this for everyone; the server for the client, whose
    // requests are the untrusted ones. Staff may lodge an application taken by phone.
    const missing = isStaff(actor.roles) ? [] : missingFields(JSON.parse(template.schema) as FormSchema, JSON.parse(record.data) as FormData);
    if (missing.length)
      throw new BadRequestException(`Complete the required fields first: ${missing.map((f) => f.label).join(", ")}.`);
    const submittedAt = new Date();
    await db.formRecord.update({
      where: { id: record.id },
      data: { submittedAt, submittedBy: actor.name, templateVersion: template.version, schemaSnapshot: template.schema },
    });
    const visit = scope ? await db.auditEvent.findUnique({ where: { id: scope }, select: { type: true } }) : null;
    await this.log(db, actor, cycleId, `${template.name} submitted`, "", "", visit ? `${visit.type} visit` : "");
    // Per-visit documents version per visit, so the type carries the scope.
    await this.snapshot(db, cycleId, scope ? `FORM:${templateKey}:${scope}` : `FORM:${templateKey}`, visit ? `${template.name} (${visit.type})` : template.name, {
      templateKey,
      scope,
      templateVersion: template.version,
      schema: JSON.parse(template.schema) as unknown,
      data: JSON.parse(record.data) as unknown,
      submittedBy: actor.name,
      submittedAt,
    });

    if (templateKey === AUDIT_PLAN_KEY && scope) await this.sendPlan(db, actor, cycleId, scope);

    if (templateKey === APPLICATION_KEY) {
      const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
      const patch = applicationToCycle(JSON.parse(record.data), cycle);
      if (Object.keys(patch).length > 0) {
        await db.certificationCycle.update({ where: { id: cycleId }, data: patch });
        await this.log(db, actor, cycleId, "Scope and standards taken from the application");
      }
      // Resubmitted after being reopened during review, it is already where it belongs.
      if (cycle.state === "APPLICATION") await this.transition(actor, cycleId, "APPLICATION_REVIEW");
    }
  }

  /** Reopening unfreezes: the draft follows the live template again. */
  async reopenForm(actor: Actor, cycleId: string, templateKey: string, scope = "") {
    if (!isStaff(actor.roles)) throw new ForbiddenException();
    const db = this.db(actor);
    const visit = await this.visitOf(db, cycleId, scope);
    // A reported audit's plan and report are the record the decision was taken on.
    if (visit?.status === "COMPLETE") throw new BadRequestException("This audit is reported complete, so its records are part of the file.");
    if (templateKey === AUDIT_PLAN_KEY && scope) {
      // A reopened plan is no longer the one the client agreed: they agree again.
      await db.auditEvent.update({
        where: { id: scope },
        data: { planSentAt: null, planAgreedAt: null, planAgreedBy: "", planAgreement: "", planObjectedAt: null },
      });
    }
    await db.formRecord.update({
      where: formKey(cycleId, templateKey, scope),
      data: { submittedAt: null, submittedBy: "", schemaSnapshot: "" },
    });
    await this.log(db, actor, cycleId, `${templateKey} reopened for editing`);
  }

  async saveApr(actor: Actor, cycleId: string, clientInput: AuditInput, feeInput: FeeInput) {
    need(actor, ["APP_REVIEWER", "SCHEME_MANAGER"], "Drafting the audit programme");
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
    need(actor, ["SCHEME_MANAGER"], "Approving an audit programme");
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
    need(actor, ["SCHEME_MANAGER", "SALES"], "Drafting a proposal");
    const db = this.db(actor);
    const apr = await db.apr.findFirst({ where: { cycleId, status: "APPROVED" }, orderBy: { version: "desc" } });
    if (!apr) throw new BadRequestException("Approve an audit programme before issuing a proposal.");
    const fees = computeFees(JSON.parse(apr.derivation), JSON.parse(apr.feeInput));
    const [last, body] = await Promise.all([
      db.proposal.findFirst({ where: { cycleId }, orderBy: { version: "desc" } }),
      this.settings.body(db),
    ]);
    const proposal = await db.proposal.create({
      data: {
        cycleId,
        aprId: apr.id,
        version: (last?.version ?? 0) + 1,
        currency: fees.currency,
        total: fees.total,
        validUntil: new Date(todayIn(actor.bodyZone).getTime() + body.proposalValidDays * 86_400_000),
      },
    });
    await this.log(db, actor, cycleId, `Proposal v${proposal.version} drafted`);
  }

  async setProposalStatus(actor: Actor, proposalId: string, status: string) {
    need(actor, ["SALES", "ADMIN"], "Sending or settling a proposal");
    const db = this.db(actor);
    const current = await db.proposal.findUniqueOrThrow({ where: { id: proposalId } });
    if (!PROPOSAL_MOVES[current.status]?.includes(status))
      throw new BadRequestException(`A ${current.status.toLowerCase()} proposal cannot be marked ${status.toLowerCase()}.`);
    if (status === "ACCEPTED" && current.validUntil && current.validUntil < todayIn(actor.bodyZone))
      throw new BadRequestException("This proposal has passed its validity date. Issue a new version for the client to accept.");
    const proposal = await db.proposal.update({
      where: { id: proposalId },
      data: {
        status,
        sentAt: status === "SENT" ? new Date() : undefined,
        decidedAt: status === "ACCEPTED" || status === "DECLINED" ? new Date() : undefined,
      },
    });
    await this.log(db, actor, proposal.cycleId, `Proposal v${proposal.version} ${status.toLowerCase()}`);
    if (status === "SENT") {
      // One live offer: an older version can no longer be accepted at its old price.
      const { count } = await db.proposal.updateMany({
        where: { cycleId: proposal.cycleId, version: { lt: proposal.version }, status: { in: ["DRAFT", "SENT"] } },
        data: { status: "SUPERSEDED" },
      });
      if (count) await this.log(db, actor, proposal.cycleId, `Earlier proposal version(s) superseded by v${proposal.version}`);
      // What the client was quoted, frozen with the APR basis it was priced from.
      const apr = await db.apr.findUniqueOrThrow({ where: { id: proposal.aprId } });
      const derivation = JSON.parse(apr.derivation) as Parameters<typeof computeFees>[0];
      await this.snapshot(db, proposal.cycleId, "PROPOSAL", `Proposal v${proposal.version}`, {
        proposal,
        aprVersion: apr.version,
        derivation,
        fees: computeFees(derivation, JSON.parse(apr.feeInput)),
      });
    }
    // Accepting a quote is when the money becomes real: the agreed schedule
    // turns into draft invoices, ready for an administrator to check and issue.
    if (status === "ACCEPTED") {
      const generated = await this.invoicing.generateFromAcceptedProposal(db, proposal.cycleId);
      if ("created" in generated && (generated.created ?? 0) > 0)
        await this.log(db, actor, proposal.cycleId, `${generated.created} invoice(s) drafted from the accepted proposal`);
      await this.contractOnAcceptance(actor, proposal.cycleId);
    }
    return { cycleId: proposal.cycleId };
  }

  /**
   * An accepted proposal is the contract, so the cycle moves on by itself —
   * whoever recorded the acceptance, the client in the portal included. If
   * something is still owed (the impartiality assessment), it stays where it
   * is and the header says why.
   */
  async contractOnAcceptance(actor: Actor, cycleId: string) {
    try {
      await this.transition({ ...actor, roles: ["ADMIN"] }, cycleId, "CONTRACTED");
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
    }
  }

  async addRisk(
    actor: Actor,
    cycleId: string,
    input: { category?: string; description?: string; likelihood?: number; impact?: number; treatment?: string },
  ) {
    need(actor, ["APP_REVIEWER", "SCHEME_MANAGER"], "Recording an impartiality risk");
    const db = this.db(actor);
    await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { id: true } });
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

  async planAudit(actor: Actor, cycleId: string, type: string) {
    need(actor, ["SCHEME_MANAGER", "ADMIN"], "Planning an audit");
    await this.planVisit(this.db(actor), actor, cycleId, type);
  }

  /** The visit itself, sized from the approved APR and sampled across the sites. */
  private async planVisit(db: ScopedTx, actor: Actor, cycleId: string, type: string) {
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
      `${AUDIT_TYPES[type as keyof typeof AUDIT_TYPES] ?? type} audit planned`,
      "",
      "",
      sample.length > 1 ? `Sites sampled: ${sample.map((x) => x.name).join(", ")}` : "",
    );
  }

  /**
   * One day of auditing on a visit. Days need not be consecutive — five audit
   * days can fall across ten calendar days and several sites, with travel in
   * between left unlogged. The visit's planned window follows the days.
   */
  async addAuditDay(actor: Actor, auditEventId: string, input: { date: string; siteId?: string; days?: number; note?: string }) {
    need(actor, ["SCHEME_MANAGER", "ADMIN", "AUDITOR"], "Logging audit days");
    const db = this.db(actor);
    const event = await db.auditEvent.findUniqueOrThrow({
      where: { id: auditEventId },
      include: { cycle: { select: { organizationId: true } } },
    });
    if (event.status === "COMPLETE") throw new BadRequestException("This audit is reported complete, so its days are fixed.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")) throw new BadRequestException("Choose the date of the audit day.");
    const date = new Date(`${input.date}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException("Choose the date of the audit day.");
    const days = Number(input.days ?? 1);
    if (!(days > 0 && days <= 10) || Math.round(days * 4) !== days * 4)
      throw new BadRequestException("Log mandays in quarter-day steps, up to 10 on one date.");

    // A site must be the client's own; the scoped read already confines it to this body.
    const site = input.siteId
      ? await db.site.findFirst({ where: { id: input.siteId, organizationId: event.cycle.organizationId }, select: { id: true, name: true } })
      : null;
    if (input.siteId && !site) throw new BadRequestException("That site is not one of this client's.");
    if (await db.auditDay.findFirst({ where: { auditEventId, date, siteId: site?.id ?? null } }))
      throw new BadRequestException("That date and location is already logged. Change its mandays by removing it and adding it again.");

    await db.auditDay.create({ data: { auditEventId, date, siteId: site?.id ?? null, days, note: (input.note ?? "").trim().slice(0, 200) } });
    await this.syncWindow(db, auditEventId);
    await this.log(db, actor, event.cycleId, `${event.type} audit day added`, "", "", `${input.date} · ${site?.name ?? "remote"} · ${days} manday(s)`);
    return { cycleId: event.cycleId };
  }

  async removeAuditDay(actor: Actor, dayId: string) {
    need(actor, ["SCHEME_MANAGER", "ADMIN", "AUDITOR"], "Logging audit days");
    const db = this.db(actor);
    const day = await db.auditDay.findUniqueOrThrow({ where: { id: dayId }, include: { auditEvent: true } });
    if (day.auditEvent.status === "COMPLETE") throw new BadRequestException("This audit is reported complete, so its days are fixed.");
    await db.auditDay.delete({ where: { id: dayId } });
    await this.syncWindow(db, day.auditEventId);
    await this.log(db, actor, day.auditEvent.cycleId, `${day.auditEvent.type} audit day removed`, "", "", day.date.toISOString().slice(0, 10));
    return { cycleId: day.auditEvent.cycleId };
  }

  /** The visit's planned window is derived from its days, so the two cannot disagree. */
  private async syncWindow(db: ScopedPrisma, auditEventId: string) {
    const span = daySpan(await db.auditDay.findMany({ where: { auditEventId }, select: { date: true, days: true } }));
    await db.auditEvent.update({ where: { id: auditEventId }, data: { plannedStart: span?.first ?? null, plannedEnd: span?.last ?? null } });
  }

  /**
   * Sweeps every certified cycle and sends at most one advance notice each —
   * six months, three, one and one week before a surveillance or
   * recertification audit is due. Same shape as the invoice dunning sweep:
   * the AuditReminder row is claimed before sending, so two sweeps at once
   * cannot both write to a client, and a second run the same day sends nothing.
   */
  async runAuditNotices(actor: Actor) {
    const db = this.db(actor);
    const [cycles, issuer] = await Promise.all([
      db.certificationCycle.findMany({
        where: { decisionDate: { not: null }, state: { notIn: ["WITHDRAWN", "REFUSED"] } },
        include: {
          organization: true,
          auditReminders: { select: { step: true } },
          auditEvents: { include: { days: { include: { site: { select: { name: true } } }, orderBy: { date: "asc" } } } },
        },
      }),
      this.settings.issuer(db),
    ]);
    const now = todayIn(actor.bodyZone);
    let sent = 0;

    for (const cycle of cycles) {
      const notice = dueNotice(whatsComing(cycle, now), cycle.auditReminders.map((r) => r.step), now);
      if (!notice) continue;
      const to = cycle.organization.contactEmail || cycle.organization.billingEmail;
      if (!to) continue;

      let claim;
      try {
        claim = await db.auditReminder.create({ data: { cycleId: cycle.id, step: notice.key } });
      } catch {
        continue;
      }
      const message = renderAuditNoticeEmail(
        {
          organizationName: cycle.organization.name,
          cycleReference: cycle.reference,
          label: notice.item.label,
          dueDate: notice.item.dueDate!,
          days: (notice.item.visit?.days ?? []).map((d) => ({ date: d.date, days: d.days, site: d.site?.name ?? "" })),
          issuerName: issuer.name,
          issuerFooter: issuer.footer,
        },
        notice.step.key,
        signInUrl(`/portal/${cycle.id}`),
      );
      const result = await this.email.send(actor.bodyId, { to, kind: "AUDIT_REMINDER", message });
      // The claim stands even if the transport failed: the attempt is in the outbox.
      await db.auditReminder.update({ where: { id: claim.id }, data: { emailId: result.id } });
      await this.log(db, actor, cycle.id, `Audit notice sent: ${notice.item.label}`, "", "", `${notice.step.lead} ahead, to ${to}`);
      sent += 1;
    }
    return { sent };
  }

  /**
   * Certificates past their expiry date are marked EXPIRED, so the register,
   * the portal and the public check all say so without each re-deriving it.
   * Recertification reactivates the same certificate as its next version.
   */
  async expireCertificates(actor: Actor) {
    const db = this.db(actor);
    const lapsed = await db.certificate.findMany({
      // Lapses at the start of its expiry date in the office, as it always did in UTC.
      where: { status: { in: ["ACTIVE", "SUSPENDED"] }, expiryDate: { lte: todayIn(actor.bodyZone) } },
      select: { id: true, cycleId: true, number: true, status: true, expiryDate: true, cycle: { select: { organization: true } } },
    });
    let expired = 0;
    const issuer = lapsed.length ? await this.settings.issuer(db) : null;
    for (const c of lapsed) {
      // Conditional, so two sweeps at once log the expiry once.
      const { count } = await db.certificate.updateMany({ where: { id: c.id, status: c.status }, data: { status: "EXPIRED" } });
      if (!count) continue;
      await this.log(db, actor, c.cycleId, `Certificate ${c.number} expired`);
      expired += count;
      // ISO 17021-1 §9.6.3.2.4: the client is told, and the consequences explained.
      const org = c.cycle.organization;
      const to = org.contactEmail || org.billingEmail;
      if (!to || !issuer) continue;
      const message = renderExpiryEmail(
        {
          organizationName: org.name,
          certificateNumber: c.number,
          expiredOn: c.expiryDate,
          restoreBy: addMonths(c.expiryDate, 6),
          issuerName: issuer.name,
          issuerFooter: issuer.footer,
        },
        signInUrl(`/portal/${c.cycleId}`),
      );
      await this.email.send(actor.bodyId, { to, kind: "CERTIFICATE_EXPIRED", message });
      await this.log(db, actor, c.cycleId, "Client told the certificate has expired", "", "", `to ${to}`);
    }
    return { expired };
  }

  /** The approved programme was sized on these sites: change them through a new APR version. */
  private async sitesOpen(db: ScopedPrisma, cycleId: string) {
    const cycle = await db.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: { aprs: { orderBy: { version: "desc" }, take: 1, select: { status: true } } },
    });
    if (sitesLocked(cycle.aprs))
      throw new BadRequestException("The approved audit programme was sized on these sites. Start a new APR version, then change them.");
    return cycle;
  }

  /** Sites are editable up to the point an APR is approved; the rules are the client file's. */
  async addSite(actor: Actor, cycleId: string, input: SiteInput) {
    const db = this.db(actor);
    const cycle = await this.sitesOpen(db, cycleId);
    const site = await this.clients.addSite(db, cycle.organizationId, input);
    await this.log(db, actor, cycleId, `Site added: ${site.name}`);
  }

  async removeSite(actor: Actor, cycleId: string, siteId: string) {
    const db = this.db(actor);
    const cycle = await this.sitesOpen(db, cycleId);
    const site = await this.clients.removeSite(db, cycle.organizationId, siteId);
    await this.log(db, actor, cycleId, `Site removed: ${site.name}`);
  }

  async assignTeamMember(actor: Actor, auditEventId: string, userId: string, role = "AUDITOR") {
    need(actor, ["SCHEME_MANAGER", "ADMIN"], "Appointing the audit team");
    const db = this.db(actor);
    const { cycleId, cycle } = await db.auditEvent.findUniqueOrThrow({
      where: { id: auditEventId },
      select: { cycleId: true, cycle: { select: { schemes: true } } },
    });
    await this.assertTeamOpen(db, auditEventId);
    // A foreign user id fails here: the scoped read cannot see it.
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, competences: true } });
    // Impartiality first: it is the stronger bar, and the one that cannot be fixed by training.
    await this.settings.assertNoConflict(db, userId, cycleId);
    if (role === "TEAM_LEADER" || role === "AUDITOR") {
      const held = new Set(user.competences.split(","));
      const schemes = (JSON.parse(cycle.schemes || "[]") as { scheme: string }[]).map((s) => s.scheme);
      const missing = schemes.filter((s) => !held.has(s));
      if (missing.length > 0)
        throw new BadRequestException(
          `${user.name} is not recorded as competent for ${missing.map((s) => SCHEME_NAMES[s] ?? s).join(", ")} (ISO 17021-1 §7.1). Add it in Settings › People, or assign them as a technical expert or observer.`,
        );
    }
    await db.auditEvent.update({ where: { id: auditEventId }, data: { team: { create: { userId, role } } } });
    await this.log(db, actor, cycleId, `${user.name} appointed to the audit team`, "", "", role);
    return { cycleId };
  }

  /**
   * Only while the visit is open. Who audited is what keeps them out of the
   * technical review and the decision; dropping them afterwards would clear
   * them for both.
   */
  async removeTeamMember(actor: Actor, memberId: string) {
    need(actor, ["SCHEME_MANAGER", "ADMIN"], "Appointing the audit team");
    const db = this.db(actor);
    const member = await db.auditTeamMember.findUniqueOrThrow({ where: { id: memberId }, include: { auditEvent: true, user: { select: { name: true } } } });
    if (member.auditEvent.status === "COMPLETE")
      throw new BadRequestException("This audit is reported complete, so its team is part of the record.");
    await this.assertTeamOpen(db, member.auditEventId);
    await db.auditTeamMember.delete({ where: { id: memberId } });
    await this.log(db, actor, member.auditEvent.cycleId, `${member.user.name} removed from the audit team`);
    return { cycleId: member.auditEvent.cycleId };
  }

  async completeAudit(
    actor: Actor,
    auditEventId: string,
    input: { actualStart?: string; actualEnd?: string; conclusion?: string; recommendation?: string },
  ) {
    need(actor, ["AUDITOR", "SCHEME_MANAGER"], "Reporting an audit complete");
    const db = this.db(actor);
    const visit = await db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId }, include: { team: true } });
    if (visit.status === "COMPLETE") throw new BadRequestException("This audit is already reported complete.");
    // ISO 17021-1 §9.2.2: every audit has a named leader who answers for the report.
    if (!visit.team.some((t) => t.role === "TEAM_LEADER")) throw new BadRequestException("Appoint a team leader before reporting the audit complete.");
    // IAF MD 2 / §7.1.2: the team as a whole holds the client's IAF codes. Checked
    // here rather than on appointment, so a team can be built up a member at a time.
    const scope = await db.certificationCycle.findUniqueOrThrow({ where: { id: visit.cycleId }, select: { schemes: true, organization: { select: { iafCodes: true } } } });
    const codes = parseIafCodes(scope.organization.iafCodes);
    if (codes.length) {
      const covering = visit.team.filter((m) => COVERING_ROLES.includes(m.role)).map((m) => m.userId);
      const allocs = await db.iafAllocation.findMany({ where: { userId: { in: covering } } });
      const schemes = (JSON.parse(scope.schemes || "[]") as { scheme: string }[]).map((s) => s.scheme);
      const gaps = uncovered(schemes, codes, allocs, "AUDIT");
      if (gaps.length)
        throw new BadRequestException(
          `The audit team is not allocated ${gaps.map((g) => `IAF ${g.iafCode} for ${SCHEME_NAMES[g.scheme] ?? g.scheme}`).join(", ")} (IAF MD 2). Add a team member or technical expert who holds it.`,
        );
    }
    const noPlan = planBlock(visit);
    if (noPlan) throw new BadRequestException(noPlan);
    // Left blank, the actual window is the logged days, not today.
    const span = daySpan(await db.auditDay.findMany({ where: { auditEventId }, select: { date: true, days: true } }));
    const today = todayIn(actor.bodyZone);
    const day = (s: string | undefined, fallback: Date) => {
      if (!s) return fallback;
      const d = new Date(s);
      // Strict: "2026-02-30" must not roll over into March.
      if (Number.isNaN(d.getTime()) || (/^\d{4}-\d{2}-\d{2}$/.test(s) && d.toISOString().slice(0, 10) !== s))
        throw new BadRequestException(`"${s}" is not a date.`);
      return d;
    };
    const actualStart = day(input.actualStart, span?.first ?? today);
    const actualEnd = day(input.actualEnd, span?.last ?? today);
    // The six-month window and the surveillance programme are counted from these dates.
    if (actualEnd > today) throw new BadRequestException("An audit cannot be reported complete with an end date in the future.");
    if (actualEnd < actualStart) throw new BadRequestException("The audit cannot end before it starts.");
    // §9.3.1: Stage 2 is reported only once Stage 1 is, and does not predate it.
    if (visit.type === "STAGE2") {
      const stage1 = await db.auditEvent.findMany({ where: { cycleId: visit.cycleId, type: "STAGE1" }, select: { status: true, actualEnd: true } });
      if (stage1.some((s) => s.status !== "COMPLETE")) throw new BadRequestException("Report the Stage 1 audit complete before Stage 2.");
      if (stage1.some((s) => s.actualEnd && actualStart < s.actualEnd))
        throw new BadRequestException("Stage 2 cannot start before Stage 1 ended (ISO 17021-1 §9.3.1).");
    }
    const event = await db.auditEvent.update({
      where: { id: auditEventId },
      data: {
        status: "COMPLETE",
        actualStart,
        actualEnd,
        conclusion: input.conclusion ?? "",
        recommendation: input.recommendation ?? "",
      },
    });
    await this.log(db, actor, event.cycleId, `${event.type} audit reported complete`);
    return { cycleId: event.cycleId };
  }

  /**
   * The team named in a sent plan is the team the client was told about and
   * may object to (§9.2.3.5). Changing it means reopening the plan, so the
   * client sees the new team and agrees again.
   */
  private async assertTeamOpen(db: ScopedPrisma, auditEventId: string) {
    const visit = await db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId }, select: { planSentAt: true } });
    if (visit.planSentAt)
      throw new BadRequestException(
        "The audit plan naming this team has been sent to the client. Reopen the plan, change the team, and send it again (ISO 17021-1 §9.2.3.5).",
      );
  }

  /** A submitted plan goes to the client to agree, and any earlier answer is void. */
  private async sendPlan(db: ScopedPrisma, actor: Actor, cycleId: string, visitId: string) {
    const visit = await db.auditEvent.update({
      where: { id: visitId },
      data: { planSentAt: new Date(), planAgreedAt: null, planAgreedBy: "", planAgreement: "", planObjectedAt: null },
      include: {
        team: { include: { user: { select: { name: true } } } },
        cycle: { include: { organization: true } },
      },
    });
    const label = `${AUDIT_TYPES[visit.type as keyof typeof AUDIT_TYPES] ?? visit.type} audit`;
    const org = visit.cycle.organization;
    const to = org.contactEmail || org.billingEmail;
    if (to) {
      const issuer = await this.settings.issuer(db);
      const span = daySpan(await db.auditDay.findMany({ where: { auditEventId: visitId }, select: { date: true, days: true } }));
      const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
      const message = renderAuditPlanEmail(
        {
          organizationName: org.name,
          cycleReference: visit.cycle.reference,
          label,
          dates: span ? (span.first.getTime() === span.last.getTime() ? fmt(span.first) : `${fmt(span.first)} to ${fmt(span.last)}`) : "",
          team: visit.team.map((t) => ({ name: t.user.name, role: TEAM_ROLES[t.role as keyof typeof TEAM_ROLES] ?? t.role })),
          issuerName: issuer.name,
          issuerFooter: issuer.footer,
        },
        signInUrl(`/portal/${cycleId}/audits`),
      );
      await this.email.send(actor.bodyId, { to, kind: "AUDIT_PLAN", message });
    }
    await this.log(db, actor, cycleId, `Audit plan sent to the client: ${label}`, "", "", to ? `to ${to}` : "no client email on file");
  }

  /**
   * Agreement obtained outside the portal — a reply email, a call — recorded
   * with how it was obtained. Also how a considered objection is overruled:
   * the objection stays on the visit and in the log.
   */
  async recordPlanAgreement(actor: Actor, auditEventId: string, how: string) {
    need(actor, ["SCHEME_MANAGER", "ADMIN", "AUDITOR"], "Recording the client's agreement to the audit plan");
    const db = this.db(actor);
    const visit = await db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId } });
    if (!visit.planSentAt) throw new BadRequestException("Submit the audit plan first; there is nothing for the client to agree yet.");
    if (visit.status === "COMPLETE") throw new BadRequestException("This audit is reported complete.");
    const note = how.trim().slice(0, 500);
    if (!note) throw new BadRequestException("Say how the client agreed the plan, e.g. \"by email from the MD, 3 November\".");
    await db.auditEvent.update({
      where: { id: auditEventId },
      data: { planAgreedAt: new Date(), planAgreedBy: `${actor.name} (recorded)`, planAgreement: note },
    });
    await this.log(db, actor, visit.cycleId, `Client agreement to the ${visit.type} audit plan recorded`, "", "", note);
    return { cycleId: visit.cycleId };
  }

  async addFinding(
    actor: Actor,
    auditEventId: string,
    input: { type?: string; clause?: string; description?: string; evidence?: string },
  ) {
    need(actor, ["AUDITOR", "SCHEME_MANAGER"], "Raising a finding");
    const db = this.db(actor);
    const type = input.type ?? "MINOR";
    const [count, event, body] = await Promise.all([
      db.finding.count({ where: { auditEventId } }),
      db.auditEvent.findUniqueOrThrow({ where: { id: auditEventId } }),
      this.settings.body(db),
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
        dueDate: type === "OFI" ? null : new Date(todayIn(actor.bodyZone).getTime() + (type === "MAJOR" ? body.majorNcDays : body.minorNcDays) * 86_400_000),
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
    need(actor, ["AUDITOR", "SCHEME_MANAGER"], "Verifying or closing a finding");
    const db = this.db(actor);
    const current = await db.finding.findUniqueOrThrow({ where: { id: findingId } });
    // Left out means unchanged: a partial save never reopens a closed finding.
    const status = input.status ?? current.status;
    if (status === "CLOSED") {
      const blocked = findingCloseBlock({
        type: current.type,
        correction: input.correction ?? current.correction,
        rootCause: input.rootCause ?? current.rootCause,
        correctiveAction: input.correctiveAction ?? current.correctiveAction,
      });
      if (blocked) throw new BadRequestException(blocked);
    }
    const finding = await db.finding.update({
      where: { id: findingId },
      data: {
        status,
        // Left out means unchanged: never blank the client's own response.
        correction: input.correction,
        rootCause: input.rootCause,
        correctiveAction: input.correctiveAction,
        // The date it was first closed stands: correcting a typo later must not
        // push a Stage 2 major past its six months.
        closedAt: status === "CLOSED" ? (current.closedAt ?? new Date()) : null,
      },
      include: { auditEvent: true },
    });
    await this.log(db, actor, finding.auditEvent.cycleId, `Finding ${finding.reference} moved to ${status}`);
    return { cycleId: finding.auditEvent.cycleId };
  }

  /**
   * IAF MD 2: whoever reviews the report or decides must hold the client's IAF
   * codes for each standard. Checked only once the client's codes are on file,
   * so a body that has not started allocating codes is not stopped by it.
   */
  private async assertReviewCompetence(db: ScopedPrisma, actor: Actor, cycleId: string) {
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { schemes: true, organization: { select: { iafCodes: true } } } });
    const codes = parseIafCodes(cycle.organization.iafCodes);
    if (!codes.length) return;
    const schemes = (JSON.parse(cycle.schemes || "[]") as { scheme: string }[]).map((s) => s.scheme);
    const allocs = await db.iafAllocation.findMany({ where: { userId: actor.id } });
    const gaps = uncovered(schemes, codes, allocs, "REVIEW");
    if (gaps.length)
      throw new BadRequestException(
        `You are not allocated ${gaps.map((g) => `IAF ${g.iafCode} for ${SCHEME_NAMES[g.scheme] ?? g.scheme}`).join(", ")} for technical review and decision (IAF MD 2). Ask the scheme manager to allocate it under Competence, or pass the review to someone who holds it.`,
      );
  }

  async recordReview(
    actor: Actor,
    cycleId: string,
    input: { type?: string; outcome?: string; comments?: string; auditEventId?: string },
  ) {
    const db = this.db(actor);
    const type = input.type ?? "APPLICATION";
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, include: WORKFLOW_INCLUDE });
    const blocked = reviewBlock({ cycle, actor }, type);
    if (blocked) throw new BadRequestException(blocked);
    await this.settings.assertNoConflict(db, actor.id, cycleId);
    if (type === "TECHNICAL" || type === "DECISION") await this.assertReviewCompetence(db, actor, cycleId);
    if (input.auditEventId && !cycle.auditEvents.some((a) => a.id === input.auditEventId))
      throw new BadRequestException("That audit is not part of this certification cycle.");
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

