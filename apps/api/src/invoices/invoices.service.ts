import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { nextStep } from "@iinone/core/dunning";
import { renderInvoiceEmail, renderReceiptEmail, renderReminderEmail } from "@iinone/core/email-render";
import {
  creditNoteFrom,
  daysOverdue,
  draftsFromSchedule,
  dueDateFrom,
  numberHead,
  statusOf,
  totals,
  type LineInput,
} from "@iinone/core/invoice";
import { computeFees } from "@iinone/core/manday/fees";
import { manual, mintToken, provider, providerByKey } from "@iinone/core/payments";
import { isStaff, ownsCycle } from "@iinone/core/portal";
import { payUrl } from "@iinone/core/routes";
import { safeZone, todayIn } from "@iinone/core/timezone";
import type { Actor } from "../auth/auth.guard.js";
import { EmailService } from "../email/email.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { InvoiceDoc } from "./pdf/InvoiceDoc.js";

/**
 * Invoicing: raise, issue, credit, void, take payment, chase, collect.
 *
 * Issuing is the point of no return — it assigns the number, starts the payment
 * clock and freezes the exchange rate. After that, everything is a payment, a
 * credit note or a void.
 */

const WITH_MONEY = { lines: { orderBy: { order: "asc" } }, payments: true } as const;
const linesOf = (inv: { lines: LineInput[] }) => inv.lines as LineInput[];

const shapeOf = (
  invoice: { number: string | null; kind: string; currency: string; dueDate: Date | null; cycle: { reference: string; organization: { name: string } } },
  t: { total: number; balance: number },
  issuer: { name: string; footer: string },
) => ({
  number: invoice.number,
  kind: invoice.kind,
  currency: invoice.currency,
  total: t.total,
  balance: t.balance,
  dueDate: invoice.dueDate,
  organizationName: invoice.cycle.organization.name,
  cycleReference: invoice.cycle.reference,
  issuerName: issuer.name,
  issuerFooter: issuer.footer,
});

export type InvoiceEdit = {
  title?: string;
  notes?: string;
  currency?: string;
  fxRate?: number;
  defaultTaxRate?: number;
  defaultTaxLabel?: string;
  lines: { label: string; qty: number; unit: number; taxRate: number }[];
};

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
  ) {}

  /** Raising and settling money is administration or sales, never an auditor. */
  private billing(actor: Actor) {
    if (!actor.roles.includes("ADMIN") && !actor.roles.includes("SALES"))
      throw new BadRequestException("Only an administrator or Business Development can manage invoices.");
    return this.prisma.scoped(actor.bodyId);
  }

  private log(db: ScopedPrisma, actor: Actor | null, cycleId: string, action: string, detail = "") {
    return db.auditLog.create({ data: { cycleId, actorId: actor?.id || null, action, detail } });
  }

  private load(db: ScopedPrisma, id: string) {
    return db.invoice.findUniqueOrThrow({ where: { id }, include: { ...WITH_MONEY, cycle: { include: { organization: true } } } });
  }

  /**
   * Sequential per kind and year. Counting carries a theoretical race; the
   * unique constraint on `number` turns it into a failed write, never a
   * duplicated document.
   */
  private async nextNumber(db: ScopedPrisma, kind: string, prefix: string, year: number) {
    const tag = kind === "CREDIT_NOTE" ? "CN" : "INV";
    const head = numberHead(prefix, "INV");
    const used = await db.invoice.count({ where: { kind, number: { not: null, startsWith: `${head}/${tag}/${year}/` } } });
    return `${head}/${tag}/${year}/${String(used + 1).padStart(4, "0")}`;
  }

  /** The office's calendar date, for callers that hold a scoped client but no actor. */
  private async today(db: ScopedPrisma) {
    return todayIn(safeZone((await this.settings.body(db)).timeZone));
  }

  /** The decorated shape every invoice screen renders: totals and status computed once. */
  async rows(db: ScopedPrisma, where: Prisma.InvoiceWhereInput = {}) {
    const invoices = await db.invoice.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      include: {
        lines: { orderBy: { order: "asc" } },
        payments: { orderBy: { receivedAt: "asc" } },
        cycle: { include: { organization: true } },
      },
    });
    // Overdue turns at the office's midnight: due dates are calendar dates.
    const now = await this.today(db);
    return invoices.map((invoice) => {
      const t = totals(invoice.lines, invoice.payments, invoice.fxRate);
      return { invoice, totals: t, status: statusOf(invoice, t, now), daysLate: daysOverdue(invoice.dueDate, now) };
    });
  }

  register(actor: Actor) {
    return this.rows(this.prisma.scoped(actor.bodyId));
  }

  async forCycle(actor: Actor, cycleId: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const [cycle, rows] = await Promise.all([
      db.certificationCycle.findUniqueOrThrow({
        where: { id: cycleId },
        include: { proposals: { where: { status: "ACCEPTED" }, take: 1 } },
      }),
      this.rows(db, { cycleId }),
    ]);
    return { cycle, rows };
  }

  async detail(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const [issuer, invoice] = await Promise.all([
      this.settings.issuer(db),
      db.invoice.findUniqueOrThrow({
        where: { id },
        include: {
          lines: { orderBy: { order: "asc" } },
          payments: { orderBy: { receivedAt: "asc" } },
          credits: true,
          creditNotes: { include: { lines: true } },
          emails: { orderBy: { createdAt: "desc" } },
          reminders: { orderBy: { sentAt: "asc" } },
          cycle: { include: { organization: true } },
        },
      }),
    ]);
    return { issuer, invoice };
  }

  outbox(actor: Actor) {
    return this.prisma
      .scoped(actor.bodyId)
      .emailMessage.findMany({
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { invoice: { select: { id: true, number: true, cycleId: true } } },
      })
      // A sign-in link in the outbox is a way into somebody else's account.
      .then((rows) => rows.map((m) => (m.kind === "AUTH" && !actor.roles.includes("ADMIN") ? { ...m, bodyHtml: "" } : m)))
      .then((messages) => ({ messages, configured: Boolean(process.env.RESEND_API_KEY) }));
  }

  /** Staff, or the client who owns the cycle — and only an issued document. */
  async pdf(actor: Actor, id: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const invoice = await this.load(db, id);
    if (!isStaff(actor.roles) && (!ownsCycle(actor, invoice.cycle) || invoice.status === "DRAFT"))
      throw new ForbiddenException();
    return this.renderPdf(db, invoice);
  }

  private async renderPdf(db: ScopedPrisma, invoice: Awaited<ReturnType<InvoicesService["load"]>>) {
    const issuer = await this.settings.issuer(db);
    const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
    const org = invoice.cycle.organization;
    const doc = createElement(InvoiceDoc, {
      issuer,
      invoice: {
        number: invoice.number,
        kind: invoice.kind,
        title: invoice.title,
        notes: invoice.notes,
        currency: invoice.currency,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        lines: invoice.lines,
        payments: invoice.payments,
        organization: { name: org.name, address: org.address, country: org.country, contactName: org.contactName },
        cycleReference: invoice.cycle.reference,
        scopeStatement: invoice.cycle.scopeStatement,
      },
      totals: t,
    });
    return {
      filename: `${(invoice.number ?? "draft").replace(/\//g, "-")}.pdf`,
      content: await renderToBuffer(doc as never),
    };
  }

  /**
   * The accepted proposal's fee schedule as draft invoices, one per year row.
   * Authorisation is the caller's. Idempotent on (proposal, year, stage).
   */
  async generateFromAcceptedProposal(db: ScopedPrisma, cycleId: string) {
    const [proposal, existing, cycle] = await Promise.all([
      db.proposal.findFirst({ where: { cycleId, status: "ACCEPTED" }, orderBy: { version: "desc" }, include: { apr: true } }),
      db.invoice.findMany({ where: { cycleId }, select: { scheduleYear: true, scheduleStage: true, proposalId: true } }),
      db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, include: { organization: true } }),
    ]);
    if (!proposal) return { error: "No accepted proposal on this cycle to invoice against." as const };

    const fees = computeFees(JSON.parse(proposal.apr.derivation), JSON.parse(proposal.apr.feeInput));
    const seen = new Set(existing.filter((e) => e.proposalId === proposal.id).map((e) => `${e.scheduleYear}:${e.scheduleStage}`));
    const drafts = draftsFromSchedule(fees).filter((d) => !seen.has(`${d.scheduleYear}:${d.scheduleStage}`));
    if (!drafts.length) return { ok: true as const, created: 0, version: proposal.version };

    const base = cycle.organization.baseCurrency || fees.currency;
    await db.$transaction(
      drafts.map((d) =>
        db.invoice.create({
          data: {
            cycleId,
            proposalId: proposal.id,
            title: d.title,
            currency: d.currency,
            fxBase: base,
            fxRate: 1,
            scheduleYear: d.scheduleYear,
            scheduleStage: d.scheduleStage,
            lines: { create: d.lines },
          },
        }),
      ),
    );
    return { ok: true as const, created: drafts.length, version: proposal.version };
  }

  async generate(actor: Actor, cycleId: string) {
    const db = this.billing(actor);
    const result = await this.generateFromAcceptedProposal(db, cycleId);
    if ("error" in result) throw new BadRequestException(result.error);
    if (result.created > 0) await this.log(db, actor, cycleId, `${result.created} invoice(s) drafted from proposal v${result.version}`);
    return { created: result.created };
  }

  async create(actor: Actor, cycleId: string) {
    const db = this.billing(actor);
    const cycle = await db.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: { organization: true, proposals: { orderBy: { version: "desc" }, take: 1 } },
    });
    const invoice = await db.invoice.create({
      data: {
        cycleId,
        title: "Ad-hoc charge",
        currency: cycle.proposals[0]?.currency ?? cycle.organization.baseCurrency ?? "USD",
        fxBase: cycle.organization.baseCurrency || "USD",
        lines: { create: [{ order: 0, label: "", qty: 1, unit: 0, taxRate: 0 }] },
      },
    });
    await this.log(db, actor, cycleId, "Ad-hoc invoice drafted");
    return { id: invoice.id, cycleId };
  }

  /**
   * The invoice mirrored and negated. Voiding is only honest before anything
   * has been paid; after that the correction is its own numbered document.
   */
  async creditNote(actor: Actor, invoiceId: string) {
    const db = this.billing(actor);
    const parent = await this.load(db, invoiceId);
    if (parent.kind === "CREDIT_NOTE") throw new BadRequestException("A credit note cannot itself be credited.");
    if (parent.status !== "ISSUED") throw new BadRequestException("Only an issued invoice can be credited.");
    const draft = creditNoteFrom(parent, linesOf(parent));
    const note = await db.invoice.create({
      data: {
        cycleId: parent.cycleId,
        kind: "CREDIT_NOTE",
        creditsInvoiceId: parent.id,
        title: draft.title,
        currency: parent.currency,
        fxBase: parent.fxBase,
        fxRate: parent.fxRate,
        defaultTaxRate: parent.defaultTaxRate,
        defaultTaxLabel: parent.defaultTaxLabel,
        lines: { create: draft.lines },
      },
    });
    await this.log(db, actor, parent.cycleId, `Credit note drafted against ${parent.number ?? "invoice"}`);
    return { id: note.id, cycleId: parent.cycleId };
  }

  /** Lines are replaced wholesale — simpler than diffing, and only ever on a draft. */
  async save(actor: Actor, invoiceId: string, edit: InvoiceEdit) {
    const db = this.billing(actor);
    const invoice = await this.load(db, invoiceId);
    if (invoice.status !== "DRAFT") throw new BadRequestException("An issued document cannot be edited.");
    const label = edit.defaultTaxLabel ?? invoice.defaultTaxLabel;
    const num = (n: number) => (Number.isFinite(n) ? n : 0);
    const lines = edit.lines
      .map((l, i) => ({ order: i, label: l.label.trim(), qty: num(l.qty), unit: num(l.unit), taxRate: num(l.taxRate), taxLabel: label }))
      .filter((l) => l.label);
    const fxRate = edit.fxRate ?? 1;
    const currency = (edit.currency ?? invoice.currency).trim().toUpperCase();
    try {
      new Intl.NumberFormat("en", { style: "currency", currency });
    } catch {
      throw new BadRequestException("Use a three-letter ISO 4217 currency code, such as USD or EUR.");
    }
    await db.$transaction([
      db.invoiceLine.deleteMany({ where: { invoiceId } }),
      db.invoice.update({
        where: { id: invoiceId },
        data: {
          title: edit.title ?? "",
          notes: edit.notes ?? "",
          currency,
          fxRate: fxRate > 0 ? fxRate : 1,
          defaultTaxRate: edit.defaultTaxRate ?? 0,
          defaultTaxLabel: edit.defaultTaxLabel ?? "VAT",
          lines: { create: lines },
        },
      }),
    ]);
    return { cycleId: invoice.cycleId };
  }

  async issue(actor: Actor, invoiceId: string) {
    const db = this.billing(actor);
    const invoice = await this.load(db, invoiceId);
    if (invoice.status !== "DRAFT") throw new BadRequestException("This document has already been issued.");
    const lines = linesOf(invoice);
    if (!lines.length) throw new BadRequestException("Add at least one line before issuing.");
    const t = totals(lines, [], invoice.fxRate);
    if (invoice.kind === "INVOICE" && t.total <= 0)
      throw new BadRequestException("An invoice must be for a positive amount. Raise a credit note instead.");
    if (invoice.kind === "CREDIT_NOTE" && t.total >= 0)
      throw new BadRequestException("A credit note must be for a negative amount.");

    if (invoice.kind === "CREDIT_NOTE" && invoice.creditsInvoiceId) {
      // Never more credit than the invoice was for, and never against a voided one.
      const parent = await db.invoice.findUniqueOrThrow({
        where: { id: invoice.creditsInvoiceId },
        include: { lines: true, creditNotes: { where: { status: "ISSUED" }, include: { lines: true } } },
      });
      if (parent.status !== "ISSUED") throw new BadRequestException("The invoice this credits is no longer issued.");
      const credited = parent.creditNotes.reduce((n, c) => n - totals(linesOf(c), [], c.fxRate).total, 0);
      if (credited - t.total > totals(linesOf(parent), [], parent.fxRate).total + 0.005)
        throw new BadRequestException("This would credit more than the invoice was for.");
    }

    const issueDate = todayIn(actor.bodyZone);
    const billing = await this.settings.billing(db);
    let number = "";
    // Two issues at once can count the same next number; the unique index
    // refuses the second, which takes the one after.
    for (let attempt = 0; ; attempt++) {
      number = await this.nextNumber(db, invoice.kind, billing.prefix, issueDate.getUTCFullYear());
      try {
        const { count } = await db.invoice.updateMany({
          where: { id: invoiceId, status: "DRAFT" },
          data: {
            status: "ISSUED",
            number,
            issueDate,
            // A credit note is not chased, so it carries no due date.
            dueDate: invoice.kind === "CREDIT_NOTE" ? null : dueDateFrom(issueDate, billing.paymentTermsDays),
          },
        });
        if (!count) throw new BadRequestException("This document has already been issued.");
        break;
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002" || attempt >= 9) throw e;
      }
    }

    // Issuing a credit note settles the parent by that much, recorded as a
    // payment so the balance falls, dunning stops and reconciliation sees it.
    // Capped at what is outstanding, so it never pushes a balance negative.
    if (invoice.kind === "CREDIT_NOTE" && invoice.creditsInvoiceId) {
      const parent = await this.load(db, invoice.creditsInvoiceId);
      const outstanding = totals(linesOf(parent), parent.payments, parent.fxRate).balance;
      const offset = Math.min(Math.abs(t.total), outstanding);
      if (offset > 0)
        await db.payment.create({
          data: { invoiceId: parent.id, amount: offset, method: "OFFSET", reference: number, receivedAt: issueDate },
        });
    }

    await this.log(db, actor, invoice.cycleId, `${invoice.kind === "CREDIT_NOTE" ? "Credit note" : "Invoice"} issued`, `${t.total.toFixed(2)} ${invoice.currency}`);
    return { cycleId: invoice.cycleId };
  }

  /** Only before any money has moved; after that the trail must show the correction. */
  async void(actor: Actor, invoiceId: string, reason: string) {
    const db = this.billing(actor);
    const invoice = await this.load(db, invoiceId);
    if (invoice.status === "VOID") return { cycleId: invoice.cycleId };
    if (invoice.payments.length > 0)
      throw new BadRequestException("Payments have been recorded against this invoice. Raise a credit note instead.");
    await db.invoice.update({ where: { id: invoiceId }, data: { status: "VOID", voidReason: reason.trim() || "No reason given" } });
    // A pay link already sent must stop working.
    await db.paymentIntent.updateMany({ where: { invoiceId, status: "PENDING" }, data: { status: "EXPIRED" } });
    await this.log(db, actor, invoice.cycleId, `${invoice.number ?? "Draft invoice"} voided`, reason);
    return { cycleId: invoice.cycleId };
  }

  async recordPayment(actor: Actor, invoiceId: string, p: { amount: number; method?: string; reference?: string; receivedAt?: string }) {
    const db = this.billing(actor);
    const invoice = await this.load(db, invoiceId);
    if (invoice.status !== "ISSUED") throw new BadRequestException("Only an issued invoice can take a payment.");
    if (!Number.isFinite(p.amount) || p.amount <= 0) throw new BadRequestException("Enter a positive amount.");
    const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
    // Half a cent of slack for a client paying the exact rounded balance.
    if (p.amount > t.balance + 0.005)
      throw new BadRequestException(
        `That is more than the ${t.balance.toFixed(2)} ${invoice.currency} outstanding. Record the balance, or raise a credit note.`,
      );
    await db.payment.create({
      data: {
        invoiceId,
        amount: p.amount,
        method: p.method || "BANK_TRANSFER",
        reference: p.reference ?? "",
        receivedAt: p.receivedAt ? new Date(p.receivedAt) : todayIn(actor.bodyZone),
      },
    });
    await this.log(db, actor, invoice.cycleId, `Payment recorded on ${invoice.number}`, `${p.amount.toFixed(2)} ${invoice.currency}`);
    return { cycleId: invoice.cycleId };
  }

  async deletePayment(actor: Actor, paymentId: string) {
    const db = this.billing(actor);
    const held = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    // These mirror another record (an issued credit note, a settled card payment) that would stay behind.
    if (held.method === "OFFSET" || held.intentId)
      throw new BadRequestException("This payment comes from a credit note or a card settlement and cannot be removed.");
    const payment = await db.payment.delete({ where: { id: paymentId }, include: { invoice: true } });
    await this.log(db, actor, payment.invoice.cycleId, `Payment removed from ${payment.invoice.number}`);
    return { cycleId: payment.invoice.cycleId };
  }

  /** Shared by the issue email, the reminders and the receipt. */
  private async emailShape(db: ScopedPrisma, invoiceId: string) {
    const [invoice, issuer] = await Promise.all([this.load(db, invoiceId), this.settings.issuer(db)]);
    const org = invoice.cycle.organization;
    return { invoice, to: org.billingEmail || org.contactEmail, shape: shapeOf(invoice, totals(linesOf(invoice), invoice.payments, invoice.fxRate), issuer) };
  }

  async emailInvoice(actor: Actor, invoiceId: string) {
    const db = this.billing(actor);
    const { invoice, to, shape } = await this.emailShape(db, invoiceId);
    if (invoice.status !== "ISSUED") throw new BadRequestException("Issue the document before sending it.");
    if (!to) throw new BadRequestException("No billing or contact email on file for this organisation.");
    const intent = await this.ensureIntent(db, invoiceId);
    const result = await this.email.send(actor.bodyId, {
      to,
      invoiceId,
      kind: invoice.kind === "CREDIT_NOTE" ? "CREDIT_NOTE" : "INVOICE",
      message: renderInvoiceEmail(shape, intent?.url),
      // Rendered fresh so the attachment always matches the row.
      attachment: await this.renderPdf(db, invoice),
    });
    await this.log(db, actor, invoice.cycleId, `${invoice.number} emailed to ${to}`, result.error ?? result.status);
    if (result.status === "FAILED") throw new BadRequestException(result.error ?? "Send failed.");
    return { cycleId: invoice.cycleId, status: result.status };
  }

  async resendEmail(actor: Actor, emailId: string) {
    const db = this.billing(actor);
    const original = await db.emailMessage.findUniqueOrThrow({ where: { id: emailId } });
    const result = await this.email.send(actor.bodyId, {
      to: original.to,
      cc: original.cc,
      invoiceId: original.invoiceId ?? undefined,
      kind: original.kind as "INVOICE",
      message: { subject: original.subject, bodyHtml: original.bodyHtml },
    });
    if (result.status === "FAILED") throw new BadRequestException(result.error ?? "Send failed.");
    return { status: result.status };
  }

  /**
   * Sweeps every open invoice and sends at most one chase each. `nextStep`
   * returns only the latest step due, and the Reminder row's unique
   * (invoiceId, step) makes a second run the same day a no-op.
   */
  async runDunning(actor: Actor) {
    const db = this.billing(actor);
    const open = await db.invoice.findMany({
      where: { kind: "INVOICE", status: "ISSUED" },
      include: { ...WITH_MONEY, reminders: true, cycle: { include: { organization: true } } },
    });
    const now = todayIn(actor.bodyZone);
    const [{ steps }, issuer] = await Promise.all([this.settings.billing(db), this.settings.issuer(db)]);
    let sent = 0;

    for (const invoice of open) {
      const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
      const step = nextStep(invoice, statusOf(invoice, t, now), invoice.reminders.map((r) => r.step), now, steps);
      if (!step) continue;
      const org = invoice.cycle.organization;
      const to = org.billingEmail || org.contactEmail;
      if (!to) continue;

      // Claim the step BEFORE sending: the unique (invoiceId, step) is the lock
      // between a client and a duplicate chase. A refused claim means someone
      // else has it — skip quietly rather than abort the sweep.
      let claim;
      try {
        claim = await db.reminder.create({ data: { invoiceId: invoice.id, step: step.key } });
      } catch {
        continue;
      }
      // A provider outage sends the chase without a pay link rather than burning the claimed step.
      const intent = await this.ensureIntent(db, invoice.id).catch(() => null);
      const message = renderReminderEmail(shapeOf(invoice, t, issuer), step, intent?.url);
      const result = await this.email.send(actor.bodyId, { to, invoiceId: invoice.id, kind: "REMINDER", message });
      // The claim stands even when the transport failed: a broken mailbox must
      // not be re-chased on every run. The attempt is in the outbox.
      await db.reminder.update({ where: { id: claim.id }, data: { emailId: result.id } });
      await this.log(db, actor, invoice.cycleId, `Reminder ${step.key} sent for ${invoice.number}`, `${daysOverdue(invoice.dueDate, now)} days overdue`);
      sent += 1;
    }
    return { sent };
  }

  /**
   * A live pay link, reusing an unexpired one rather than minting a fresh token
   * on every reminder — otherwise last week's email stops working.
   */
  private async ensureIntent(db: ScopedPrisma, invoiceId: string): Promise<{ url: string } | null> {
    const invoice = await this.load(db, invoiceId);
    if (invoice.kind !== "INVOICE" || invoice.status !== "ISSUED") return null;
    const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
    if (t.balance <= 0.005) return null;

    // A link minted under another provider (say, the local one before Stripe) is not reused.
    const p = provider();
    if (!p) return null;
    const now = new Date();
    const slug = (await this.settings.body(db)).slug;
    const live = await db.paymentIntent.findFirst({
      where: { invoiceId, provider: p.key, status: "PENDING", expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    if (live) return { url: payUrl(slug, live.token) };

    const token = await mintToken();
    const created = await p.createIntent({
      invoiceId,
      amount: t.balance,
      currency: invoice.currency,
      reference: invoice.number ?? invoiceId,
      returnUrl: payUrl(slug, token),
    });
    await db.paymentIntent.create({
      data: {
        invoiceId,
        provider: p.key,
        externalId: created.externalId,
        token,
        amount: t.balance,
        currency: invoice.currency,
        expiresAt: new Date(now.getTime() + 30 * 86_400_000),
      },
    });
    return { url: created.redirectUrl ?? payUrl(slug, token) };
  }

  async createPaymentIntent(actor: Actor, invoiceId: string) {
    const db = this.billing(actor);
    const intent = await this.ensureIntent(db, invoiceId);
    if (!intent) throw new BadRequestException("This invoice has nothing outstanding to collect.");
    const { cycleId } = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { cycleId: true } });
    return { url: intent.url, cycleId };
  }

  /** The public pay page: the body by slug, the intent by its token. No session. */
  async payPage(slug: string, token: string) {
    const body = await this.prisma.certificationBody.findUnique({ where: { slug } });
    if (!body) throw new NotFoundException();
    const db = this.prisma.scoped(body.id);
    const [issuer, intent] = await Promise.all([
      this.settings.issuer(db),
      db.paymentIntent.findUnique({
        where: { token },
        include: {
          invoice: { include: { lines: { orderBy: { order: "asc" } }, payments: true, cycle: { include: { organization: true } } } },
        },
      }),
    ]);
    return { issuer, intent };
  }

  /**
   * The pay page's own action. The caller holds nothing but the token: the
   * token IS the authorisation, checked here. Settlement goes through the same
   * path a real provider's webhook uses.
   */
  async settleByToken(slug: string, token: string) {
    const body = await this.prisma.certificationBody.findUnique({ where: { slug } });
    if (!body) throw new NotFoundException();
    const db = this.prisma.scoped(body.id);
    const intent = await db.paymentIntent.findUnique({ where: { token }, include: { invoice: true } });
    if (!intent) throw new BadRequestException("This payment link is not valid.");
    if (intent.status === "SUCCEEDED") return { cycleId: intent.invoice.cycleId, already: true };
    if (intent.status !== "PENDING") throw new BadRequestException("This payment link is no longer active.");
    if (intent.expiresAt && intent.expiresAt < new Date())
      throw new BadRequestException("This payment link has expired. Please contact us for a new one.");
    if (intent.provider !== "manual" || !manual.ready())
      throw new BadRequestException("This invoice is collected through an external payment provider.");
    const settled = await this.settleIntent(db, intent.externalId);
    if ("error" in settled) throw new BadRequestException(settled.error);
    return { cycleId: intent.invoice.cycleId, already: false };
  }

  /**
   * The single place an intent turns into money. The status check and the
   * write share one transaction, and that is the whole replay defence: a
   * webhook delivered twice finds SUCCEEDED and creates nothing.
   */
  private async settleIntent(db: ScopedPrisma, externalId: string, via?: string) {
    const receivedAt = await this.today(db);
    try {
      return await db.$transaction(async (tx) => {
        const intent = await tx.paymentIntent.findFirst({ where: { externalId }, include: { invoice: true } });
        if (!intent) return { error: "Unknown payment reference." as const };
        if (via && intent.provider !== via) return { error: "Unknown payment reference." as const };
        if (intent.status === "SUCCEEDED") return { ok: true as const, already: true };
        // A local link on a voided or settled invoice is dead. A real provider
        // has already taken the money, so that is banked and shows as a credit to refund.
        let amount = intent.amount;
        if (intent.provider === "manual") {
          const inv = await tx.invoice.findUniqueOrThrow({ where: { id: intent.invoiceId }, include: WITH_MONEY });
          const { balance } = totals(linesOf(inv), inv.payments, inv.fxRate);
          amount = Math.min(amount, Math.round(balance * 100) / 100);
          if (inv.status !== "ISSUED" || balance <= 0.005) {
            await tx.paymentIntent.updateMany({ where: { id: intent.id, status: "PENDING" }, data: { status: "EXPIRED" } });
            return { error: "This invoice has nothing left to pay." as const };
          }
        }
        // Claimed, not read-then-written: two deliveries at once bank one payment.
        const { count } = await tx.paymentIntent.updateMany({
          where: { id: intent.id, status: "PENDING" },
          data: { status: "SUCCEEDED", settledAt: new Date() },
        });
        if (count === 0) return { ok: true as const, already: true };
        // The amount the intent was raised for, never one a caller names.
        await tx.payment.create({
          data: { invoiceId: intent.invoiceId, amount, method: "CARD", reference: externalId, intentId: intent.id, receivedAt },
        });
        return { ok: true as const, already: false, invoiceId: intent.invoiceId, amount };
      });
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Settlement failed." };
    }
  }

  /**
   * A provider's settlement. Anything unauthenticated is a 400 with no side
   * effect; a replay is harmless; a failed receipt never fails the settlement.
   */
  async webhook(key: string, rawBody: string, signature: string | null): Promise<[number, string]> {
    const adapter = providerByKey(key);
    // Only the provider in force: the unsigned local adapter must not answer once a real one is configured.
    if (!adapter || provider()?.key !== key) return [404, "Unknown provider"];
    const event = adapter.verifyWebhook(rawBody, signature);
    if (!event) return [400, "Rejected"];
    if (event.status !== "SUCCEEDED") return [200, "Acknowledged"];

    // No session here: the intent says which certification body is being paid.
    const intent = await this.prisma.paymentIntent.findFirst({
      where: { externalId: event.externalId },
      select: { invoice: { select: { bodyId: true } } },
    });
    if (!intent) return [404, "Unknown intent"];
    const bodyId = intent.invoice.bodyId;
    const db = this.prisma.scoped(bodyId);

    const result = await this.settleIntent(db, event.externalId, key);
    if ("error" in result) return [422, String(result.error)];
    if (!result.already && result.invoiceId) {
      try {
        const { to, shape } = await this.emailShape(db, result.invoiceId);
        if (to) await this.email.send(bodyId, { to, invoiceId: result.invoiceId, kind: "RECEIPT", message: renderReceiptEmail(shape, result.amount ?? event.amount) });
      } catch {
        /* recorded in the outbox as FAILED; the money is already banked */
      }
    }
    return [200, "Settled"];
  }
}
