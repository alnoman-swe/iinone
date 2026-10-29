"use server";

import { revalidatePath } from "next/cache";

import { refreshCycle } from "@/lib/refresh";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { requireStaff } from "@/lib/portal-server";
import { generateFromAcceptedProposal } from "@/lib/invoicing-server";
import {
  creditNoteFrom,
  daysOverdue,
  dueDateFrom,
  numberHead,
  statusOf,
  totals,
  type LineInput,
} from "@iinone/core/invoice";
import { billingSettings, bodySlug, getIssuer } from "@/lib/settings-server";
import { nextStep } from "@/lib/dunning";
import { renderInvoiceEmail, renderReceiptEmail, renderReminderEmail } from "@/lib/email/render";
import { sendEmail } from "@/lib/email/send";
import { mintToken, provider } from "@/lib/payments";
import { payUrl } from "@/lib/routes";

/**
 * Invoicing lives in its own module rather than in `actions.ts`, which is
 * already near seven hundred lines and covers the whole certification
 * lifecycle. Same conventions throughout: authorise, guard, mutate, log,
 * revalidate, return `{ ok }` or `{ error }`.
 *
 * Every guard here is re-checked server-side even where the UI hides the
 * button, because a server action is invocable by id from anywhere.
 */

/** Raising and settling money is administration or sales, never an auditor. */
const canBill = (roles: string[]) => roles.includes("ADMIN") || roles.includes("SALES");

/** Returns the refusal reason, or null when the actor may bill. */
async function authorise(): Promise<string | null> {
  await requireStaff();
  const actor = await currentActor();
  return canBill(actor.roles)
    ? null
    : "Only an administrator or Business Development can manage invoices.";
}

function refresh(cycleId?: string) {
  revalidatePath("/invoices");
  revalidatePath("/invoices/outbox");
  // The client reads these same invoices in the portal, so both surfaces go.
  if (cycleId) refreshCycle(cycleId);
}

async function log(cycleId: string, action: string, detail = "") {
  const actor = await currentActor();
  await prisma.auditLog.create({ data: { cycleId, actorId: actor.id, action, detail } });
}

const WITH_MONEY = { lines: { orderBy: { order: "asc" } }, payments: true } as const;

/** The one shape every guard below reasons about. */
async function loadInvoice(id: string) {
  return prisma.invoice.findUniqueOrThrow({
    where: { id },
    include: {
      ...WITH_MONEY,
      cycle: { include: { organization: true } },
    },
  });
}

const linesOf = (inv: { lines: LineInput[] }) => inv.lines as LineInput[];

/**
 * Sequential per kind and year, matching `issueCertificate`'s scheme. Counting
 * rows carries the same theoretical race as that function does: two
 * simultaneous issues could compute the same sequence. The unique constraint on
 * `number` turns that into a failed write rather than a duplicated document,
 * which for a single-body prototype is the right trade.
 */
async function nextNumber(kind: string, prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const tag = kind === "CREDIT_NOTE" ? "CN" : "INV";
  // Changing the prefix restarts the sequence under the new one, which is what
  // a certification body renaming itself wants.
  const head = numberHead(prefix, "INV");
  const used = await prisma.invoice.count({
    where: { kind, number: { not: null, startsWith: `${head}/${tag}/${year}/` } },
  });
  return `${head}/${tag}/${year}/${String(used + 1).padStart(4, "0")}`;
}

// ------------------------------------------------------------------ creating

/**
 * Turns the approved fee schedule into one draft per year row. Called
 * automatically when a proposal is accepted, and available as a button for a
 * cycle whose proposal was accepted before invoicing existed.
 *
 * Idempotent by (proposalId, scheduleYear, scheduleStage): re-accepting a
 * proposal, or pressing the button twice, adds nothing.
 */
export async function generateInvoices(cycleId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const result = await generateFromAcceptedProposal(cycleId);
  if ("error" in result) return result;

  if (result.created > 0) {
    await log(cycleId, `${result.created} invoice(s) drafted from proposal v${result.version}`);
  }
  refresh(cycleId);
  return { ok: true, created: result.created };
}

export async function createInvoice(cycleId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const cycle = await prisma.certificationCycle.findUniqueOrThrow({
    where: { id: cycleId },
    include: { organization: true, proposals: { orderBy: { version: "desc" }, take: 1 } },
  });

  const invoice = await prisma.invoice.create({
    data: {
      cycleId,
      title: "Ad-hoc charge",
      currency: cycle.proposals[0]?.currency ?? cycle.organization.baseCurrency ?? "USD",
      fxBase: cycle.organization.baseCurrency || "USD",
      lines: { create: [{ order: 0, label: "", qty: 1, unit: 0, taxRate: 0 }] },
    },
  });

  await log(cycleId, "Ad-hoc invoice drafted");
  refresh(cycleId);
  return { ok: true, id: invoice.id };
}

/**
 * A credit note is the invoice mirrored and negated. It exists because voiding
 * is only honest before anything has been paid — once money has moved, the
 * correction has to be its own document with its own number.
 */
export async function createCreditNote(invoiceId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const parent = await loadInvoice(invoiceId);
  if (parent.kind === "CREDIT_NOTE") return { error: "A credit note cannot itself be credited." };
  if (parent.status !== "ISSUED") return { error: "Only an issued invoice can be credited." };

  const draft = creditNoteFrom(parent, linesOf(parent));
  const note = await prisma.invoice.create({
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

  await log(parent.cycleId, `Credit note drafted against ${parent.number ?? "@iinone/core/invoice"}`);
  refresh(parent.cycleId);
  return { ok: true, id: note.id };
}

// ------------------------------------------------------------------- editing

/** Lines are replaced wholesale — simpler than diffing, and only ever on a draft. */
export async function saveInvoice(invoiceId: string, formData: FormData) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const invoice = await loadInvoice(invoiceId);
  if (invoice.status !== "DRAFT") return { error: "An issued document cannot be edited." };

  const labels = formData.getAll("label").map(String);
  const qtys = formData.getAll("qty").map(Number);
  const units = formData.getAll("unit").map(Number);
  const rates = formData.getAll("taxRate").map(Number);

  const lines = labels
    .map((label, i) => ({
      order: i,
      label: label.trim(),
      qty: Number.isFinite(qtys[i]) ? qtys[i] : 0,
      unit: Number.isFinite(units[i]) ? units[i] : 0,
      taxRate: Number.isFinite(rates[i]) ? rates[i] : 0,
      taxLabel: String(formData.get("defaultTaxLabel") ?? invoice.defaultTaxLabel),
    }))
    .filter((l) => l.label);

  const fxRate = Number(formData.get("fxRate") ?? 1);

  await prisma.$transaction([
    prisma.invoiceLine.deleteMany({ where: { invoiceId } }),
    prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        title: String(formData.get("title") ?? ""),
        notes: String(formData.get("notes") ?? ""),
        currency: String(formData.get("currency") ?? invoice.currency),
        fxRate: fxRate > 0 ? fxRate : 1,
        defaultTaxRate: Number(formData.get("defaultTaxRate") ?? 0),
        defaultTaxLabel: String(formData.get("defaultTaxLabel") ?? "VAT"),
        lines: { create: lines },
      },
    }),
  ]);

  refresh(invoice.cycleId);
  return { saved: new Date().toISOString() };
}

// ----------------------------------------------------------------- lifecycle

/**
 * Issuing is the point of no return: it assigns the number, starts the payment
 * clock and freezes the exchange rate. Everything after this is a payment, a
 * credit note or a void.
 */
export async function issueInvoice(invoiceId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const invoice = await loadInvoice(invoiceId);
  if (invoice.status !== "DRAFT") return { error: "This document has already been issued." };

  const lines = linesOf(invoice);
  if (!lines.length) return { error: "Add at least one line before issuing." };

  const t = totals(lines, [], invoice.fxRate);
  if (invoice.kind === "INVOICE" && t.total <= 0) {
    return { error: "An invoice must be for a positive amount. Raise a credit note instead." };
  }
  if (invoice.kind === "CREDIT_NOTE" && t.total >= 0) {
    return { error: "A credit note must be for a negative amount." };
  }

  const issueDate = new Date();
  const billing = await billingSettings();
  await prisma.invoice.update({
    where: { id: invoiceId },
    data: {
      status: "ISSUED",
      number: await nextNumber(invoice.kind, billing.prefix),
      issueDate,
      // A credit note is not chased, so it carries no due date.
      dueDate:
        invoice.kind === "CREDIT_NOTE"
          ? null
          : dueDateFrom(issueDate, billing.paymentTermsDays),
    },
  });

  // Issuing a credit note settles the parent by that much. Recording it as a
  // payment rather than inferring the offset at read time means the parent's
  // balance falls, the dunning sequence stops on its own, and someone
  // reconciling the account sees the credit in the payment history where they
  // are looking for it. Capped at what is actually outstanding, so an
  // over-credit can never push an invoice into negative balance.
  if (invoice.kind === "CREDIT_NOTE" && invoice.creditsInvoiceId) {
    const parent = await loadInvoice(invoice.creditsInvoiceId);
    const outstanding = totals(linesOf(parent), parent.payments, parent.fxRate).balance;
    const offset = Math.min(Math.abs(t.total), outstanding);

    if (offset > 0) {
      await prisma.payment.create({
        data: {
          invoiceId: parent.id,
          amount: offset,
          method: "OFFSET",
          reference: (await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).number ?? "",
          receivedAt: issueDate,
        },
      });
    }
  }

  await log(
    invoice.cycleId,
    `${invoice.kind === "CREDIT_NOTE" ? "Credit note" : "Invoice"} issued`,
    `${t.total.toFixed(2)} ${invoice.currency}`,
  );
  refresh(invoice.cycleId);
  return { ok: true };
}

/**
 * Voiding is only available before any money has moved. After that the audit
 * trail has to show the correction, not hide the original.
 */
export async function voidInvoice(invoiceId: string, reason: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const invoice = await loadInvoice(invoiceId);
  if (invoice.status === "VOID") return { ok: true };
  if (invoice.payments.length > 0) {
    return { error: "Payments have been recorded against this invoice. Raise a credit note instead." };
  }

  await prisma.invoice.update({
    where: { id: invoiceId },
    data: { status: "VOID", voidReason: reason.trim() || "No reason given" },
  });

  await log(invoice.cycleId, `${invoice.number ?? "Draft invoice"} voided`, reason);
  refresh(invoice.cycleId);
  return { ok: true };
}

// ------------------------------------------------------------------ payments

export async function recordPayment(invoiceId: string, formData: FormData) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const invoice = await loadInvoice(invoiceId);
  if (invoice.status !== "ISSUED") {
    return { error: "Only an issued invoice can take a payment." };
  }

  const amount = Number(formData.get("amount") ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter a positive amount." };

  const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
  // Half a cent of slack, so a client paying the exact rounded balance is not
  // refused by a floating point artefact.
  if (amount > t.balance + 0.005) {
    return {
      error: `That is more than the ${t.balance.toFixed(2)} ${invoice.currency} outstanding. Record the balance, or raise a credit note.`,
    };
  }

  const receivedAt = String(formData.get("receivedAt") ?? "");
  await prisma.payment.create({
    data: {
      invoiceId,
      amount,
      method: String(formData.get("method") ?? "BANK_TRANSFER"),
      reference: String(formData.get("reference") ?? ""),
      receivedAt: receivedAt ? new Date(receivedAt) : new Date(),
    },
  });

  await log(invoice.cycleId, `Payment recorded on ${invoice.number}`, `${amount.toFixed(2)} ${invoice.currency}`);
  refresh(invoice.cycleId);
  return { ok: true };
}

export async function deletePayment(paymentId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const payment = await prisma.payment.delete({
    where: { id: paymentId },
    include: { invoice: true },
  });
  await log(payment.invoice.cycleId, `Payment removed from ${payment.invoice.number}`);
  refresh(payment.invoice.cycleId);
  return { ok: true };
}

// --------------------------------------------------------------------- email

/** Shared by the issue email, the reminders and the receipt. */
async function emailShape(invoiceId: string) {
  const [invoice, issuer] = await Promise.all([loadInvoice(invoiceId), getIssuer()]);
  const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
  const org = invoice.cycle.organization;

  return {
    invoice,
    t,
    to: org.billingEmail || org.contactEmail,
    shape: {
      number: invoice.number,
      kind: invoice.kind,
      currency: invoice.currency,
      total: t.total,
      balance: t.balance,
      dueDate: invoice.dueDate,
      organizationName: org.name,
      cycleReference: invoice.cycle.reference,
      issuerName: issuer.name,
      issuerFooter: issuer.footer,
    },
  };
}

/** Renders the PDF fresh so the attachment always matches the row. */
async function pdfAttachment(invoiceId: string) {
  const [{ renderToBuffer }, { InvoiceDoc }, React] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/lib/pdf/InvoiceDoc"),
    import("react"),
  ]);

  const [invoice, issuer] = await Promise.all([loadInvoice(invoiceId), getIssuer()]);
  const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
  const org = invoice.cycle.organization;

  const doc = React.createElement(InvoiceDoc, {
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
      organization: {
        name: org.name,
        address: org.address,
        country: org.country,
        contactName: org.contactName,
      },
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

export async function emailInvoice(invoiceId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const { invoice, to, shape } = await emailShape(invoiceId);
  if (invoice.status !== "ISSUED") return { error: "Issue the document before sending it." };
  if (!to) return { error: "No billing or contact email on file for this organisation." };

  const intent = await ensureIntent(invoiceId);
  const message = renderInvoiceEmail(shape, intent?.url);
  const attachment = await pdfAttachment(invoiceId);

  const result = await sendEmail({
    to,
    invoiceId,
    kind: invoice.kind === "CREDIT_NOTE" ? "CREDIT_NOTE" : "INVOICE",
    message,
    attachment,
  });

  await log(invoice.cycleId, `${invoice.number} emailed to ${to}`, result.error ?? result.status);
  refresh(invoice.cycleId);
  return result.status === "FAILED" ? { error: result.error ?? "Send failed." } : { ok: true, status: result.status };
}

export async function resendEmail(emailId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const original = await prisma.emailMessage.findUniqueOrThrow({ where: { id: emailId } });
  const result = await sendEmail({
    to: original.to,
    cc: original.cc,
    invoiceId: original.invoiceId ?? undefined,
    kind: original.kind as "INVOICE",
    message: { subject: original.subject, bodyHtml: original.bodyHtml },
  });
  refresh();
  return result.status === "FAILED"
    ? { error: result.error ?? "Send failed." }
    : { ok: true, status: result.status };
}

// ------------------------------------------------------------------- dunning

/**
 * Sweeps every open invoice and sends at most one chase each.
 *
 * `nextStep` returns only the latest step that has come due, so an invoice
 * nobody has chased in two months gets one final notice rather than four
 * emails in a row. The Reminder row's unique (invoiceId, step) is what makes a
 * second run in the same day a no-op.
 */
export async function runDunning() {
  const denied = await authorise();
  if (denied) return { error: denied };

  const open = await prisma.invoice.findMany({
    where: { kind: "INVOICE", status: "ISSUED" },
    include: { ...WITH_MONEY, reminders: true, cycle: { include: { organization: true } } },
  });

  const now = new Date();
  const [{ steps }, issuer] = await Promise.all([billingSettings(), getIssuer()]);
  let sent = 0;

  for (const invoice of open) {
    const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
    const status = statusOf(invoice, t, now);
    const step = nextStep(
      invoice,
      status,
      invoice.reminders.map((r) => r.step),
      now,
      steps,
    );
    if (!step) continue;

    const org = invoice.cycle.organization;
    const to = org.billingEmail || org.contactEmail;
    if (!to) continue;

    // Claim the step BEFORE sending, not after.
    //
    // The unique (invoiceId, step) is the only thing standing between a client
    // and being chased twice, so it has to be taken as a lock rather than
    // written as a receipt. Two sweeps running at once, or a send that succeeds
    // before its record is written, would otherwise both end in a duplicate
    // email. A refused claim means someone else has this step: skip it quietly
    // rather than letting the exception abort the whole sweep and leave every
    // remaining invoice unchased.
    let claim;
    try {
      claim = await prisma.reminder.create({
        data: { invoiceId: invoice.id, step: step.key },
      });
    } catch {
      continue;
    }

    const intent = await ensureIntent(invoice.id);
    const message = renderReminderEmail(
      {
        number: invoice.number,
        kind: invoice.kind,
        currency: invoice.currency,
        total: t.total,
        balance: t.balance,
        dueDate: invoice.dueDate,
        organizationName: org.name,
        cycleReference: invoice.cycle.reference,
        issuerName: issuer.name,
        issuerFooter: issuer.footer,
      },
      step,
      intent?.url,
    );

    const result = await sendEmail({ to, invoiceId: invoice.id, kind: "REMINDER", message });

    // The claim stands even when the transport failed. The attempt is recorded
    // in the outbox with its error, and a client with a broken mailbox must not
    // be re-chased on every subsequent run.
    await prisma.reminder.update({
      where: { id: claim.id },
      data: { emailId: result.id },
    });
    await log(
      invoice.cycleId,
      `Reminder ${step.key} sent for ${invoice.number}`,
      `${daysOverdue(invoice.dueDate, now)} days overdue`,
    );
    sent += 1;
  }

  refresh();
  return { ok: true, sent };
}

// ------------------------------------------------------------------ gateway


/**
 * Returns a live pay link, reusing an unexpired one rather than minting a fresh
 * token on every reminder — otherwise last week's email stops working the
 * moment this week's goes out.
 */
async function ensureIntent(invoiceId: string): Promise<{ url: string } | null> {
  const invoice = await loadInvoice(invoiceId);
  if (invoice.kind !== "INVOICE" || invoice.status !== "ISSUED") return null;

  const t = totals(linesOf(invoice), invoice.payments, invoice.fxRate);
  if (t.balance <= 0.005) return null;

  const now = new Date();
  const live = await prisma.paymentIntent.findFirst({
    where: { invoiceId, status: "PENDING", expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
  });
  const slug = await bodySlug();
  if (live) return { url: payUrl(slug, live.token) };

  const p = provider();
  const token = await mintToken();
  const created = await p.createIntent({
    invoiceId,
    amount: t.balance,
    currency: invoice.currency,
    reference: invoice.number ?? invoiceId,
    returnUrl: payUrl(slug, token),
  });

  await prisma.paymentIntent.create({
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

export async function createPaymentIntent(invoiceId: string) {
  const denied = await authorise();
  if (denied) return { error: denied };

  const intent = await ensureIntent(invoiceId);
  if (!intent) return { error: "This invoice has nothing outstanding to collect." };

  const invoice = await loadInvoice(invoiceId);
  refresh(invoice.cycleId);
  return { ok: true, url: intent.url };
}

/**
 * The public pay page's own action. Deliberately NOT behind `authorise()` — the
 * caller is the client, holding nothing but the token. The token IS the
 * authorisation, and it is checked here rather than assumed from the page that
 * rendered the button.
 *
 * The settlement itself goes through the same webhook path a real provider
 * would use, so the manual adapter exercises the code Stripe will run.
 */
export async function settleByToken(token: string) {
  const intent = await prisma.paymentIntent.findUnique({
    where: { token },
    include: { invoice: true },
  });

  if (!intent) return { error: "This payment link is not valid." };
  if (intent.status === "SUCCEEDED") return { ok: true, already: true };
  if (intent.status !== "PENDING") return { error: "This payment link is no longer active." };
  if (intent.expiresAt && intent.expiresAt < new Date()) {
    return { error: "This payment link has expired. Please contact us for a new one." };
  }
  if (intent.provider !== "manual") {
    return { error: "This invoice is collected through an external payment provider." };
  }

  const settled = await settleIntent(intent.externalId, intent.amount);
  if ("error" in settled) return settled;

  revalidatePath(`/${await bodySlug()}/pay/${token}`);
  refresh(intent.invoice.cycleId);
  return { ok: true };
}

/**
 * The single place an intent turns into money, shared by the pay page and the
 * webhook route.
 *
 * The status check and the write happen in one transaction, and that is the
 * whole replay defence: a webhook delivered twice finds SUCCEEDED on the second
 * pass and creates nothing. Double-crediting an invoice means a refund
 * conversation with a client, so this is the guard worth being careful about.
 */
export async function settleIntent(externalId: string, amount: number) {
  try {
    return await prisma.$transaction(async (tx) => {
      const intent = await tx.paymentIntent.findFirst({
        where: { externalId },
        include: { invoice: true },
      });
      if (!intent) return { error: "Unknown payment reference." as const };
      if (intent.status === "SUCCEEDED") return { ok: true as const, already: true };

      const now = new Date();
      await tx.payment.create({
        data: {
          invoiceId: intent.invoiceId,
          amount,
          method: "CARD",
          reference: externalId,
          intentId: intent.id,
          receivedAt: now,
        },
      });
      await tx.paymentIntent.update({
        where: { id: intent.id },
        data: { status: "SUCCEEDED", settledAt: now },
      });

      return { ok: true as const, cycleId: intent.invoice.cycleId, invoiceId: intent.invoiceId };
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Settlement failed." };
  }
}

/** Sent after the money lands, so the client has something to file. */
export async function emailReceipt(invoiceId: string, amount: number) {
  const { invoice, to, shape } = await emailShape(invoiceId);
  if (!to) return { ok: false };
  await sendEmail({
    to,
    invoiceId,
    kind: "RECEIPT",
    message: renderReceiptEmail(shape, amount),
  });
  refresh(invoice.cycleId);
  return { ok: true };
}
