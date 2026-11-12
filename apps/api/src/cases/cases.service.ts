import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import {
  CASE_DECIDERS,
  CASE_KINDS,
  CASE_MANAGERS,
  CASE_OUTCOMES,
  caseReference,
  closeBlock,
  independenceBlock,
  involvedIn,
} from "@iinone/core/cases";
import type { Role } from "@iinone/core/domain";
import { renderCaseEmail, type CaseStep } from "@iinone/core/email-render";
import { isClient, isStaff, ownsCycle } from "@iinone/core/portal";
import { appUrl } from "@iinone/core/routes";
import type { Actor } from "../auth/auth.guard.js";
import { EmailService } from "../email/email.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";

/**
 * Appeals and complaints (ISO 17021-1 §9.7, §9.8). The rules — who may handle
 * and decide, what closing needs — are pure and live in @iinone/core/cases;
 * this service is the I/O around them: the record, its history in the audit
 * log, and the letters to whoever raised it.
 */

export type NewCase = {
  kind: string;
  subject: string;
  description: string;
  raisedByName?: string;
  raisedByEmail?: string;
  cycleId?: string;
  organizationId?: string;
  aboutClient?: boolean;
};

const cut = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

const need = (actor: Actor, roles: Role[], what: string) => {
  if (!roles.some((r) => actor.roles.includes(r)))
    throw new ForbiddenException(`${what} requires the ${roles.join(" or ")} role.`);
};

/** The parts of a case and its certification that independence and closing read. */
const CASE_INCLUDE = {
  organization: { select: { id: true, name: true, contactName: true, contactEmail: true, billingEmail: true } },
  cycle: {
    select: {
      id: true,
      reference: true,
      state: true,
      auditEvents: { select: { team: { select: { userId: true } } } },
      reviews: { select: { type: true, reviewerId: true } },
    },
  },
  handler: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
} as const;

@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly settings: SettingsService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  private load(db: ScopedPrisma, id: string) {
    return db.case.findUniqueOrThrow({ where: { id }, include: CASE_INCLUDE });
  }

  /** History: every row carries the case id, and the cycle's so it shows on the file too. */
  private log(db: ScopedPrisma, actorId: string | null, c: { id: string; cycleId: string | null; organizationId: string | null }, action: string, detail = "") {
    return db.auditLog.create({
      data: { caseId: c.id, cycleId: c.cycleId, organizationId: c.organizationId, actorId: actorId || null, action, detail },
    });
  }

  /**
   * Every letter of the process (§9.7.6, §9.8.8, §9.7.8, §9.8.10) goes through
   * the outbox, so "what did you tell them, and when" always has an answer.
   */
  private async letter(
    db: ScopedPrisma,
    bodyId: string,
    c: { id: string; reference: string; kind: string; subject: string; cycleId: string | null; organizationId: string | null; raisedByUserId: string | null },
    step: CaseStep,
    to: { email: string; name: string },
    extra: { message?: string; outcomeLabel?: string } = {},
  ) {
    if (!to.email) {
      await this.log(db, null, c, `No email on file: ${step.toLowerCase()} letter not sent`);
      return;
    }
    const issuer = await this.settings.issuer(db);
    const portal = c.cycleId && (step === "REFERRAL" || c.raisedByUserId) ? `${appUrl()}/portal/${c.cycleId}/cases` : undefined;
    const message = renderCaseEmail(
      { reference: c.reference, kind: c.kind, subject: c.subject, recipientName: to.name, issuerName: issuer.name, issuerFooter: issuer.footer, ...extra },
      step,
      portal,
    );
    await this.email.send(bodyId, { to: to.email, kind: "CASE", message });
  }

  private raiser(c: { raisedByEmail: string; raisedByName: string }) {
    return { email: c.raisedByEmail, name: c.raisedByName };
  }

  /** The next free reference for this kind and year. The unique key settles a race. */
  private async open(db: ScopedPrisma, bodyId: string, actorId: string | null, data: Omit<NewCase, "raisedByName"> & { raisedByName: string; channel: string; raisedByUserId?: string | null }) {
    const kind = data.kind;
    if (!(kind in CASE_KINDS)) throw new BadRequestException("Choose whether this is an appeal or a complaint.");
    const subject = cut(data.subject, 200);
    const description = cut(data.description, 8000);
    const raisedByName = cut(data.raisedByName, 160);
    const raisedByEmail = cut(data.raisedByEmail, 160);
    if (!subject || !description) throw new BadRequestException("Give a short subject and describe what happened.");
    if (!raisedByName) throw new BadRequestException("Say who raised it.");
    if (raisedByEmail && !raisedByEmail.includes("@")) throw new BadRequestException("That email address does not look right.");

    // A cycle names its client; a client named alone stands for itself.
    let organizationId = data.organizationId || null;
    const cycleId = data.cycleId || null;
    if (cycleId) organizationId = (await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { organizationId: true } })).organizationId;
    else if (organizationId) await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { id: true } });

    const year = new Date().getFullYear();
    const prefix = caseReference(kind, year, 0).slice(0, -3);
    for (let attempt = 0; attempt < 5; attempt++) {
      const seq = (await db.case.count({ where: { reference: { startsWith: prefix } } })) + 1 + attempt;
      try {
        const row = await db.case.create({
          data: {
            reference: caseReference(kind, year, seq),
            kind,
            channel: data.channel,
            subject,
            description,
            raisedByName,
            raisedByEmail,
            raisedByUserId: data.raisedByUserId ?? null,
            organizationId,
            cycleId,
            aboutClient: kind === "COMPLAINT" && Boolean(data.aboutClient),
            acknowledgedAt: raisedByEmail ? new Date() : null,
          },
        });
        await this.log(db, actorId, row, `${CASE_KINDS[kind as keyof typeof CASE_KINDS]} ${row.reference} received`, subject);
        await this.letter(db, bodyId, row, "RECEIVED", this.raiser(row));
        return row;
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
      }
    }
    throw new BadRequestException("Could not number the case. Please try again.");
  }

  // ---------------------------------------------------------------- staff

  list(actor: Actor, filter: { status?: string; kind?: string } = {}) {
    return this.db(actor).case.findMany({
      where: {
        ...(filter.status === "OPEN" ? { status: { not: "CLOSED" } } : filter.status ? { status: filter.status } : {}),
        ...(filter.kind ? { kind: filter.kind } : {}),
      },
      include: { organization: { select: { id: true, name: true } }, cycle: { select: { id: true, reference: true } }, handler: { select: { name: true } } },
      orderBy: { receivedAt: "desc" },
    });
  }

  /** One case, its history, and who could handle or decide it. */
  async one(actor: Actor, id: string) {
    const db = this.db(actor);
    const [row, history, people, cycles] = await Promise.all([
      this.load(db, id),
      db.auditLog.findMany({ where: { caseId: id }, include: { actor: { select: { name: true } } }, orderBy: { at: "asc" } }),
      db.user.findMany({ where: { organizationId: null }, select: { id: true, name: true, roles: true }, orderBy: { name: "asc" } }),
      // For linking a case raised without one. Newest first; a body's register is hundreds, not millions.
      db.certificationCycle.findMany({
        select: { id: true, reference: true, organization: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);
    const staff = people
      .filter((p) => p.roles.split(",").some((r) => r.trim() && r.trim() !== "CLIENT"))
      .map((p) => ({ id: p.id, name: p.name, roles: p.roles.split(",").map((r) => r.trim()).filter(Boolean) }));
    const involved = [...involvedIn(row)];
    return { case: row, history, staff, involved, cycles };
  }

  /** The cases on one certification, for its overview and the decision maker. */
  forCycle(actor: Actor, cycleId: string) {
    return this.db(actor).case.findMany({
      where: { cycleId },
      select: { id: true, reference: true, kind: true, status: true, subject: true, outcome: true, receivedAt: true },
      orderBy: { receivedAt: "desc" },
    });
  }

  async create(actor: Actor, input: NewCase) {
    if (!isStaff(actor.roles)) throw new ForbiddenException();
    const row = await this.open(this.db(actor), actor.bodyId, actor.id, {
      ...input,
      raisedByName: input.raisedByName ?? "",
      channel: "STAFF",
    });
    return { id: row.id };
  }

  /**
   * Validation (§9.7.4 a, §9.8.3): is it about certification work this body is
   * responsible for? Valid → a handler not involved in its subject takes it.
   * Not valid → that is a decision, given with reasons, and the raiser is told.
   */
  async validate(actor: Actor, id: string, f: { valid: boolean; handlerId?: string; aboutClient?: boolean; subjectUserId?: string; note?: string }) {
    need(actor, CASE_MANAGERS, "Validating an appeal or complaint");
    const db = this.db(actor);
    const row = await this.load(db, id);
    if (row.status !== "RECEIVED") throw new BadRequestException("This case has already been validated.");
    const subjectUserId = f.subjectUserId || null;
    if (subjectUserId) await db.user.findUniqueOrThrow({ where: { id: subjectUserId }, select: { id: true } });
    const subject = { ...row, subjectUserId };

    if (!f.valid) {
      const reasons = cut(f.note, 4000);
      if (!reasons) throw new BadRequestException("Give the reasons it is not valid; they are sent to whoever raised it.");
      const blocked = independenceBlock(subject, actor.id, "decide");
      if (blocked) throw new BadRequestException(blocked);
      const done = await db.case.update({
        where: { id },
        data: { status: "DECIDED", outcome: "NOT_VALID", decision: reasons, decidedById: actor.id, decidedAt: new Date(), subjectUserId },
      });
      await this.log(db, actor.id, done, "Found not valid", reasons);
      await this.letter(db, actor.bodyId, done, "DECIDED", this.raiser(done), { message: reasons, outcomeLabel: CASE_OUTCOMES.NOT_VALID });
      return { id };
    }

    const handlerId = f.handlerId ?? "";
    const handler = await db.user.findUnique({ where: { id: handlerId }, select: { id: true, name: true, roles: true, organizationId: true } });
    if (!handler || handler.organizationId) throw new BadRequestException("Choose a member of staff to handle it.");
    const blocked = independenceBlock(subject, handler.id, "handle");
    if (blocked) throw new BadRequestException(blocked);
    const aboutClient = row.kind === "COMPLAINT" && (f.aboutClient ?? row.aboutClient);
    if (aboutClient && !row.organizationId) throw new BadRequestException("Link the certified client this complaint is about first.");

    const next = await db.case.update({
      where: { id },
      data: { status: "INVESTIGATING", handlerId: handler.id, aboutClient, subjectUserId },
    });
    await this.log(db, actor.id, next, `Validated; assigned to ${handler.name}`, cut(f.note, 2000));
    return { id };
  }

  private async handlerOrManager(actor: Actor, row: { handlerId: string | null }) {
    if (row.handlerId === actor.id) return;
    need(actor, CASE_MANAGERS, "Working on an appeal or complaint you are not handling");
  }

  /**
   * Investigation notes and progress reports (§9.7.6, §9.8.8). Notes stay
   * internal; a message marked to send goes to whoever raised it.
   */
  async update(actor: Actor, id: string, f: { investigation?: string; message?: string; notify?: boolean }) {
    const db = this.db(actor);
    const row = await this.load(db, id);
    await this.handlerOrManager(actor, row);
    if (row.status !== "RECEIVED" && row.status !== "INVESTIGATING") throw new BadRequestException("This case has been decided.");
    const message = cut(f.message, 4000);
    if (f.investigation !== undefined) {
      await db.case.update({ where: { id }, data: { investigation: cut(f.investigation, 20000) } });
      await this.log(db, actor.id, row, "Investigation notes updated");
    }
    if (message) {
      await this.log(db, actor.id, row, f.notify ? "Progress report sent" : "Note added", message);
      if (f.notify) await this.letter(db, actor.bodyId, row, "UPDATE", this.raiser(row), { message });
    }
    return { id };
  }

  /** §9.8.4: a valid complaint about a certified client is referred to that client. */
  async refer(actor: Actor, id: string, f: { message?: string }) {
    const db = this.db(actor);
    const row = await this.load(db, id);
    await this.handlerOrManager(actor, row);
    if (row.kind !== "COMPLAINT" || !row.aboutClient || !row.organization) throw new BadRequestException("Only a complaint about a certified client is referred to the client.");
    if (row.status === "RECEIVED" || row.outcome === "NOT_VALID") throw new BadRequestException("Validate the complaint before referring it.");
    if (row.referredToClientAt) throw new BadRequestException("Already referred to the client.");
    const org = row.organization;
    const message = cut(f.message, 4000) || row.description;
    await this.letter(db, actor.bodyId, row, "REFERRAL", { email: org.contactEmail || org.billingEmail, name: org.contactName || org.name }, { message });
    const next = await db.case.update({ where: { id }, data: { referredToClientAt: new Date() } });
    await this.log(db, actor.id, next, `Referred to ${org.name}`, message);
    return { id };
  }

  /** The decision (§9.7.7, §9.8.9), by someone not involved in its subject. */
  async decide(actor: Actor, id: string, f: { outcome: string; decision: string; correctiveAction?: string; publicDisclosure?: string }) {
    need(actor, CASE_DECIDERS, "Deciding an appeal or complaint");
    const db = this.db(actor);
    const row = await this.load(db, id);
    if (row.status !== "INVESTIGATING") throw new BadRequestException("Only a case under investigation can be decided.");
    const blocked = independenceBlock(row, actor.id, "decide");
    if (blocked) throw new BadRequestException(blocked);
    if (!["UPHELD", "PARTLY_UPHELD", "NOT_UPHELD"].includes(f.outcome)) throw new BadRequestException("Choose the outcome.");
    const decision = cut(f.decision, 8000);
    if (!decision) throw new BadRequestException("Write the decision and its reasons; they are sent to whoever raised it.");
    const next = await db.case.update({
      where: { id },
      data: {
        status: "DECIDED",
        outcome: f.outcome,
        decision,
        correctiveAction: cut(f.correctiveAction, 4000),
        publicDisclosure: ["AGREED", "NOT_AGREED"].includes(f.publicDisclosure ?? "") ? f.publicDisclosure! : "",
        decidedById: actor.id,
        decidedAt: new Date(),
      },
    });
    const label = CASE_OUTCOMES[f.outcome as keyof typeof CASE_OUTCOMES];
    await this.log(db, actor.id, next, `Decided: ${label}`, decision);
    await this.letter(db, actor.bodyId, next, "DECIDED", this.raiser(next), { message: decision, outcomeLabel: label });
    return { id };
  }

  /** Formal notice of the end (§9.7.8, §9.8.10). Everything it stands on must be recorded first. */
  async close(actor: Actor, id: string, f: { correctiveAction?: string; publicDisclosure?: string; note?: string }) {
    need(actor, [...new Set([...CASE_MANAGERS, ...CASE_DECIDERS])], "Closing an appeal or complaint");
    const db = this.db(actor);
    const row = await this.load(db, id);
    const correctiveAction = f.correctiveAction !== undefined ? cut(f.correctiveAction, 4000) : row.correctiveAction;
    const publicDisclosure = ["AGREED", "NOT_AGREED"].includes(f.publicDisclosure ?? "") ? f.publicDisclosure! : row.publicDisclosure;
    const blocked = closeBlock({ ...row, correctiveAction, publicDisclosure });
    if (blocked) throw new BadRequestException(blocked);
    const { count } = await db.case.updateMany({
      where: { id, status: "DECIDED" },
      data: { status: "CLOSED", closedAt: new Date(), correctiveAction, publicDisclosure },
    });
    if (!count) throw new BadRequestException("This case has just been closed by someone else.");
    const note = cut(f.note, 4000);
    await this.log(db, actor.id, row, "Closed; formal notice sent", note);
    await this.letter(db, actor.bodyId, row, "CLOSED", this.raiser(row), { message: note });
    return { id };
  }

  // --------------------------------------------------------------- portal

  private async ownCycle(actor: Actor, cycleId: string) {
    const db = this.db(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { id: true, organizationId: true } });
    if (!isClient(actor.roles) || !ownsCycle(actor, cycle)) throw new ForbiddenException();
    return { db, cycle };
  }

  /** What a client may read: the status, the decision and its reasons. Never the internal notes. */
  async portalList(actor: Actor, cycleId: string) {
    const { db } = await this.ownCycle(actor, cycleId);
    return db.case.findMany({
      where: { cycleId },
      select: {
        id: true, reference: true, kind: true, status: true, subject: true, description: true,
        outcome: true, decision: true, receivedAt: true, decidedAt: true, closedAt: true, raisedByName: true,
      },
      orderBy: { receivedAt: "desc" },
    });
  }

  /** §9.7.3, §9.8.2: raising one is the client's right, and costs them nothing on their file. */
  async portalCreate(actor: Actor, cycleId: string, input: { kind: string; subject: string; description: string }) {
    const { db } = await this.ownCycle(actor, cycleId);
    const row = await this.open(db, actor.bodyId, actor.id, {
      kind: input.kind,
      subject: input.subject,
      description: input.description,
      cycleId,
      raisedByName: actor.name,
      raisedByEmail: actor.email,
      raisedByUserId: actor.id,
      channel: "PORTAL",
    });
    return { id: row.id, reference: row.reference };
  }

  // --------------------------------------------------------------- public

  /**
   * Anyone may complain or appeal without an account: a customer of a
   * certified client, a member of the public. An email address is required,
   * because the process owes them an acknowledgement, progress and an end.
   */
  async publicCreate(slug: string, input: NewCase & { organizationName?: string; certificateNumber?: string }) {
    const body = await this.prisma.certificationBody.findUnique({ where: { slug }, select: { id: true, suspendedAt: true } });
    if (!body || body.suspendedAt) throw new NotFoundException();
    if (!cut(input.raisedByEmail, 160).includes("@")) throw new BadRequestException("An email address is required so we can reply.");
    const about = [
      cut(input.organizationName, 160) && `Organisation concerned: ${cut(input.organizationName, 160)}`,
      cut(input.certificateNumber, 80) && `Certificate number: ${cut(input.certificateNumber, 80)}`,
    ].filter(Boolean);
    const row = await this.open(this.prisma.scoped(body.id), body.id, null, {
      kind: input.kind,
      subject: input.subject,
      description: [cut(input.description, 7000), ...about].filter(Boolean).join("\n\n"),
      raisedByName: input.raisedByName ?? "",
      raisedByEmail: input.raisedByEmail,
      channel: "PUBLIC",
    });
    return { reference: row.reference };
  }

  /** Staff link a case to the certification it concerns once they know which. */
  async link(actor: Actor, id: string, f: { cycleId?: string }) {
    need(actor, CASE_MANAGERS, "Linking an appeal or complaint");
    const db = this.db(actor);
    const row = await this.load(db, id);
    if (row.status === "CLOSED") throw new BadRequestException("This case is closed.");
    const cycle = f.cycleId ? await db.certificationCycle.findUniqueOrThrow({ where: { id: f.cycleId }, select: { id: true, organizationId: true, reference: true } }) : null;
    if (row.handlerId && cycle) {
      const subject = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycle.id }, select: CASE_INCLUDE.cycle.select });
      const blocked = independenceBlock({ ...row, cycle: subject }, row.handlerId, "handle");
      if (blocked) throw new BadRequestException(`The current handler is involved in that certification. ${blocked}`);
    }
    const next = await db.case.update({ where: { id }, data: { cycleId: cycle?.id ?? null, organizationId: cycle?.organizationId ?? row.organizationId } });
    await this.log(db, actor.id, next, cycle ? `Linked to ${cycle.reference}` : "Unlinked from its certification");
    return { id };
  }
}
