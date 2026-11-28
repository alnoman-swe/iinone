import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import {
  acceptanceSignature,
  clientFindingPatch,
  clientProposalDecision,
  isClient,
  isStaff,
  ownsCycle,
  sitesLocked,
  type SignatureInput,
} from "@iinone/core/portal";
import { issuerOf } from "@iinone/core/issuer";
import { APPLICATION_KEY } from "@iinone/core/workflow";
import { verifyUrl } from "@iinone/core/routes";
import type { Actor } from "../auth/auth.guard.js";
import { CyclesService } from "../cycles/cycles.service.js";
import { AppointmentsService } from "../appointments/appointments.service.js";
import { InvoicesService } from "../invoices/invoices.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";

/**
 * The client portal: one organisation's own certifications, nothing else.
 * Every read and write starts from a cycle the signed-in client owns.
 */

const MAX_FILE = 10 * 1024 * 1024;
/** What a certification file actually is. Anything else is refused, not stored. */
const ALLOWED = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|png|jpe?g|webp|zip)$/i;
const CATEGORIES = ["MS_DOCS", "EVIDENCE", "OTHER"];

export type Upload = { originalname: string; mimetype: string; size: number; buffer: Buffer };

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly invoices: InvoicesService,
    private readonly appts: AppointmentsService,
    private readonly cycles: CyclesService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  /** A cycle, only if the signed-in client's organisation owns it. */
  async cycle(actor: Actor, cycleId: string) {
    const cycle = await this.db(actor).certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: {
        organization: { include: { sites: true } },
        forms: true,
        // Status only: enough to say whether sites are locked, nothing of the working.
        aprs: { select: { status: true } },
        // A draft is the body's working, as a draft invoice is.
        proposals: { where: { status: { not: "DRAFT" } }, orderBy: { version: "desc" } },
        auditEvents: {
          include: {
            findings: true,
            team: { include: { user: { select: { id: true, name: true } } } },
            days: { include: { site: { select: { name: true } } }, orderBy: { date: "asc" } },
          },
        },
        certificate: true,
        documents: { orderBy: { createdAt: "desc" }, omit: { snapshot: true } },
      },
    });
    if (!ownsCycle(actor, cycle)) throw new ForbiddenException();
    // The client's own application, and records of their visits (plan, report).
    // Technical review, decision and the like are internal (ISO 17021-1 §8.4).
    const visits = new Set(cycle.auditEvents.map((a) => a.id));
    const forms = cycle.forms.filter((f) => f.templateKey === APPLICATION_KEY || (visits.has(f.scope) && f.submittedAt));
    const shown = new Set(forms.map((f) => `FORM:${f.templateKey}`));
    const documents = cycle.documents.filter((d) => !d.type.startsWith("FORM:") || shown.has(d.type));
    return { ...cycle, forms, documents };
  }

  private async own(actor: Actor, cycleId: string) {
    await this.db(actor).certificationCycle.findFirstOrThrow({ where: { id: cycleId, organizationId: actor.organizationId ?? "" }, select: { id: true } });
    if (!isClient(actor.roles)) throw new ForbiddenException();
    return this.db(actor);
  }

  private ownOrganization(actor: Actor) {
    if (!isClient(actor.roles) || !actor.organizationId) throw new ForbiddenException();
    return actor.organizationId;
  }

  private log(db: ScopedPrisma, actor: Actor, cycleId: string, action: string) {
    return db.auditLog.create({ data: { cycleId, actorId: actor.id, action } });
  }

  /** Organisation-level changes are recorded against every cycle it holds. */
  private async logAcross(db: ScopedPrisma, actor: Actor, organizationId: string, action: string) {
    const cycles = await db.certificationCycle.findMany({ where: { organizationId }, select: { id: true } });
    await db.auditLog.createMany({ data: cycles.map((c) => ({ cycleId: c.id, actorId: actor.id, action, detail: "via client portal" })) });
    return cycles.map((c) => c.id);
  }

  home(actor: Actor) {
    if (!actor.organizationId) return [];
    return this.db(actor).certificationCycle.findMany({
      where: { organizationId: actor.organizationId },
      include: { forms: { where: { templateKey: APPLICATION_KEY } }, proposals: { where: { status: { not: "DRAFT" } } }, auditEvents: { include: { findings: true } }, certificate: true },
      orderBy: { createdAt: "desc" },
    });
  }

  /** The portal frame: sibling cycles, what is owed, and the issuer block. */
  async frame(actor: Actor, cycleId: string) {
    const db = await this.own(actor, cycleId);
    const [siblings, invoices, issuer] = await Promise.all([
      db.certificationCycle.findMany({
        where: { organizationId: actor.organizationId! },
        orderBy: { createdAt: "desc" },
        select: { id: true, reference: true, schemes: true },
      }),
      // Never a draft: what is still being prepared is not the client's to read.
      db.invoice.findMany({ where: { cycleId, kind: "INVOICE", status: { not: "DRAFT" } }, include: { lines: true, payments: true } }),
      this.settings.issuer(db),
    ]);
    return { siblings, invoices, issuer };
  }

  async milestones(actor: Actor, cycleId: string) {
    const db = await this.own(actor, cycleId);
    return db.auditLog.findMany({ where: { cycleId, toState: { not: "" } }, select: { toState: true, at: true } });
  }

  async template(actor: Actor, cycleId: string, key: string) {
    const db = await this.own(actor, cycleId);
    const [template, issuer] = await Promise.all([db.formTemplate.findFirstOrThrow({ where: { key } }), this.settings.issuer(db)]);
    return { template, issuer };
  }

  async certificate(actor: Actor, cycleId: string) {
    const db = await this.own(actor, cycleId);
    const [body, decision, cert] = await Promise.all([
      this.settings.body(db),
      db.review.findFirst({
        where: { cycleId, type: "DECISION" },
        include: { reviewer: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      db.certificate.findUnique({ where: { cycleId }, select: { number: true } }),
    ]);
    return { issuer: issuerOf(body), decision, verifyUrl: cert ? verifyUrl(body.slug, cert.number) : "" };
  }

  async files(actor: Actor, cycleId: string) {
    const db = await this.own(actor, cycleId);
    return db.clientFile.findMany({
      where: { cycleId },
      select: { id: true, name: true, size: true, category: true, findingId: true, note: true, uploadedById: true, uploadedByName: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async invoiceList(actor: Actor, cycleId: string) {
    const db = await this.own(actor, cycleId);
    const [rows, body] = await Promise.all([
      db.invoice.findMany({
        where: { cycleId, status: { not: "DRAFT" } },
        include: {
          lines: { orderBy: { order: "asc" } },
          payments: true,
          // A live payment link, if one has been sent: the same token as the email.
          intents: { where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 1, select: { token: true, expiresAt: true } },
        },
        orderBy: { issueDate: "desc" },
      }),
      db.certificationBody.findFirstOrThrow({ select: { slug: true } }),
    ]);
    return { rows, slug: body.slug };
  }

  /** Bookable links, the offer on the chosen one, and a reschedule offer per upcoming meeting. */
  async appointments(actor: Actor, cycleId: string, type?: string) {
    const db = await this.own(actor, cycleId);
    const [appointments, links, officeZone, body] = await Promise.all([
      db.appointment.findMany({
        where: { OR: [{ cycleId }, { organizationId: actor.organizationId! }] },
        orderBy: { start: "asc" },
        include: { owner: { select: { name: true } }, link: true },
      }),
      db.bookingLink.findMany({ where: { active: true }, orderBy: { createdAt: "asc" }, include: { owner: { select: { name: true } } } }),
      this.appts.bodyZone(db),
      db.certificationBody.findFirstOrThrow({ select: { slug: true } }),
    ]);
    // Links that open a sales lead are for strangers; a client books the rest.
    const clientLinks = links.filter((l) => !l.createsLead);
    const offered = clientLinks.length ? clientLinks : links;
    const link = offered.find((l) => l.slug === type) ?? offered[0] ?? null;
    const now = new Date();
    const upcoming = appointments.filter((a) => a.start >= now && ["REQUESTED", "CONFIRMED"].includes(a.status));
    const [offer, moves] = await Promise.all([
      link ? this.appts.offeredSlots(db, link) : null,
      Promise.all(upcoming.map(async (a) => [a.id, a.link?.active ? (await this.appts.offeredSlots(db, a.link, a.id)).slots : null] as const)),
    ]);
    return { appointments, offered, link, officeZone, offer, moves: Object.fromEntries(moves), slug: body.slug };
  }

  async respondToFinding(actor: Actor, findingId: string, f: { correction?: string; rootCause?: string; correctiveAction?: string }) {
    const finding = await this.db(actor).finding.findUniqueOrThrow({ where: { id: findingId }, include: { auditEvent: true } });
    const db = await this.own(actor, finding.auditEvent.cycleId);
    // Once the auditor has verified or closed it, an answer would undo their decision.
    if (!["OPEN", "RESPONDED"].includes(finding.status)) throw new BadRequestException("This finding has been reviewed and can no longer be answered.");
    if (![f.correction, f.rootCause, f.correctiveAction].some((s) => s?.trim()))
      throw new BadRequestException("Describe the correction, its root cause or the corrective action.");
    await db.finding.update({
      where: { id: findingId },
      data: clientFindingPatch({ correction: f.correction ?? "", rootCause: f.rootCause ?? "", correctiveAction: f.correctiveAction ?? "" }),
    });
    await this.log(db, actor, finding.auditEvent.cycleId, `Client responded to finding ${finding.reference}`);
    return { cycleId: finding.auditEvent.cycleId };
  }

  /**
   * The client's answer to an audit plan (ISO 17021-1 §9.2.3.4–5): agree it,
   * or object — to a team member, the dates, anything — with a reason. An
   * objection holds the audit until staff change the plan or, having
   * considered it, record agreement another way.
   */
  async answerPlan(actor: Actor, auditEventId: string, answer: string, note = "") {
    const visit = await this.db(actor).auditEvent.findUniqueOrThrow({ where: { id: auditEventId } });
    const db = await this.own(actor, visit.cycleId);
    if (!visit.planSentAt) throw new BadRequestException("There is no plan waiting for your agreement on this audit.");
    if (visit.status === "COMPLETE") throw new BadRequestException("This audit has already taken place.");
    const reason = note.trim().slice(0, 2000);
    if (answer === "AGREE") {
      await db.auditEvent.update({
        where: { id: auditEventId },
        data: { planAgreedAt: new Date(), planAgreedBy: actor.name, planAgreement: "Agreed in the client portal", planObjectedAt: null },
      });
      await this.log(db, actor, visit.cycleId, `Client agreed the ${visit.type} audit plan`);
    } else if (answer === "OBJECT") {
      if (!reason) throw new BadRequestException("Tell us what you object to and why, so we can put it right.");
      await db.auditEvent.update({
        where: { id: auditEventId },
        data: { planObjection: reason, planObjectedAt: new Date(), planAgreedAt: null, planAgreedBy: "", planAgreement: "" },
      });
      await db.auditLog.create({
        data: { cycleId: visit.cycleId, actorId: actor.id, action: `Client objected to the ${visit.type} audit plan`, detail: reason },
      });
    } else {
      throw new BadRequestException("Agree the plan or object to it.");
    }
    return { cycleId: visit.cycleId };
  }

  /**
   * Accepting in the portal has the same consequence as staff recording it:
   * draft invoices. An acceptance is also an electronic signature — the
   * signer's name, position and drawn mark, the time, the address it came
   * from, and (in the audit log) the account that signed.
   */
  async decideProposal(actor: Actor, proposalId: string, decision: string, sign: SignatureInput = {}, ip = "") {
    const proposal = await this.db(actor).proposal.findUniqueOrThrow({ where: { id: proposalId } });
    const db = await this.own(actor, proposal.cycleId);
    const outcome = clientProposalDecision(proposal, decision);
    if ("error" in outcome) throw new BadRequestException(outcome.error);
    const signed = outcome.status === "ACCEPTED" ? acceptanceSignature(sign) : null;
    if (signed && "error" in signed) throw new BadRequestException(signed.error);

    await db.proposal.update({
      where: { id: proposalId },
      data: { status: outcome.status, decidedAt: new Date(), ...(signed ? { ...signed, signerIp: ip.slice(0, 64) } : {}) },
    });
    await db.auditLog.create({
      data: {
        cycleId: proposal.cycleId,
        actorId: actor.id,
        action: `Client ${outcome.status.toLowerCase()} proposal v${proposal.version}`,
        detail: signed
          ? `Signed electronically by ${signed.signerName}${signed.signerTitle ? `, ${signed.signerTitle}` : ""}${ip ? ` from ${ip}` : ""}`
          : "via client portal",
      },
    });
    if (outcome.status === "ACCEPTED") {
      const generated = await this.invoices.generateFromAcceptedProposal(db, proposal.cycleId);
      if ("created" in generated && (generated.created ?? 0) > 0)
        await this.log(db, actor, proposal.cycleId, `${generated.created} invoice(s) drafted from the accepted proposal`);
      await this.cycles.contractOnAcceptance(actor, proposal.cycleId);
    }
    return { cycleId: proposal.cycleId };
  }

  async saveContact(actor: Actor, f: { contactName?: string; contactEmail?: string; contactPhone?: string; address?: string; website?: string }) {
    const organizationId = this.ownOrganization(actor);
    const db = this.db(actor);
    await db.organization.update({
      where: { id: organizationId },
      data: { contactName: f.contactName ?? "", contactEmail: f.contactEmail ?? "", contactPhone: f.contactPhone ?? "", address: f.address ?? "", website: f.website ?? "" },
    });
    return { cycleIds: await this.logAcross(db, actor, organizationId, "Client updated the organisation contact details") };
  }

  /** Sites feed the manday calculation: frozen for the client once an APR on them is approved. */
  private async assertSitesEditable(db: ScopedPrisma, organizationId: string) {
    const aprs = await db.apr.findMany({ where: { cycle: { organizationId } }, select: { status: true } });
    if (sitesLocked(aprs))
      throw new BadRequestException("Your audit programme has been approved, so site details are now fixed. Contact us to change them.");
  }

  async saveSite(actor: Actor, siteId: string | null, f: { name?: string; address?: string; employees?: number; processes?: string }) {
    const organizationId = this.ownOrganization(actor);
    const db = this.db(actor);
    await this.assertSitesEditable(db, organizationId);
    const data = { name: f.name ?? "", address: f.address ?? "", employees: Number(f.employees ?? 0), processes: f.processes ?? "" };
    if (!data.name.trim()) throw new BadRequestException("A site needs a name.");
    if (siteId) {
      // The where clause carries the ownership check: a foreign id updates nothing.
      const { count } = await db.site.updateMany({ where: { id: siteId, organizationId }, data });
      if (count === 0) throw new ForbiddenException();
      return { cycleIds: await this.logAcross(db, actor, organizationId, `Client updated site "${data.name}" (${data.employees} employees)`) };
    }
    await db.site.create({ data: { ...data, organizationId } });
    return { cycleIds: await this.logAcross(db, actor, organizationId, `Client added site "${data.name}" (${data.employees} employees)`) };
  }

  async removeSite(actor: Actor, siteId: string) {
    const organizationId = this.ownOrganization(actor);
    const db = this.db(actor);
    await this.assertSitesEditable(db, organizationId);
    const site = await db.site.findFirstOrThrow({ where: { id: siteId, organizationId } });
    if (site.isHeadOffice) throw new BadRequestException("The head office cannot be removed.");
    await db.site.delete({ where: { id: siteId } });
    return { cycleIds: await this.logAcross(db, actor, organizationId, `Client removed site "${site.name}"`) };
  }

  async upload(actor: Actor, cycleId: string, files: Upload[], f: { findingId?: string; category?: string; note?: string }) {
    const db = await this.own(actor, cycleId);
    const real = files.filter((x) => x.size > 0);
    if (real.length === 0) throw new BadRequestException("Choose a file to upload.");
    for (const x of real) {
      if (!ALLOWED.test(x.originalname)) throw new BadRequestException(`${x.originalname}: upload PDF, Office, image, CSV, text or ZIP files.`);
      if (x.size > MAX_FILE) throw new BadRequestException(`${x.originalname} is over 10 MB. Split it or compress it first.`);
    }
    // Evidence must point at a finding on this certification; anything else is filed as a document.
    const finding = f.findingId
      ? await db.finding.findFirst({ where: { id: f.findingId, auditEvent: { cycleId } }, select: { id: true, reference: true } })
      : null;
    if (f.findingId && !finding) throw new BadRequestException("That finding is not on this certification.");
    const category = finding ? "EVIDENCE" : f.category || "OTHER";
    if (!CATEGORIES.includes(category)) throw new BadRequestException("Choose what the file is.");
    const note = (f.note ?? "").trim().slice(0, 500);
    for (const x of real)
      await db.clientFile.create({
        data: {
          cycleId,
          findingId: finding?.id ?? null,
          category,
          name: x.originalname.slice(0, 200),
          mime: x.mimetype || "application/octet-stream",
          size: x.size,
          data: new Uint8Array(x.buffer),
          note,
          uploadedById: actor.id,
          uploadedByName: actor.name,
        },
      });
    await this.log(db, actor, cycleId, `Uploaded ${real.length === 1 ? real[0].originalname : `${real.length} files`}${finding ? ` as evidence for ${finding.reference}` : ""}`);
    return { cycleId };
  }

  /** A client may withdraw their own upload; staff copies are never touched here. */
  async deleteFile(actor: Actor, fileId: string) {
    const file = await this.db(actor).clientFile.findUniqueOrThrow({ where: { id: fileId }, select: { cycleId: true, name: true, uploadedById: true } });
    const db = await this.own(actor, file.cycleId);
    if (file.uploadedById !== actor.id) throw new BadRequestException("Only the person who uploaded a file can remove it.");
    await db.clientFile.delete({ where: { id: fileId } });
    await this.log(db, actor, file.cycleId, `Removed uploaded file ${file.name}`);
    return { cycleId: file.cycleId };
  }

  /** One uploaded file, for staff of the body or the client who owns the cycle. */
  async download(actor: Actor, fileId: string) {
    const file = await this.db(actor).clientFile.findUniqueOrThrow({
      where: { id: fileId },
      omit: { data: false },
      include: { cycle: { select: { organizationId: true } } },
    });
    if (!isStaff(actor.roles) && !ownsCycle(actor, file.cycle)) throw new ForbiddenException();
    return file;
  }
}
