/**
 * Turns an invoice into the words that get sent. Pure and free of Prisma, so
 * the wording is testable without a database or a network.
 *
 * The formatters are local rather than imported from `components/ui.tsx`: that
 * module pulls in React and Phosphor, and this one has to run under `node --test`.
 */

import type { NoticeKey } from "./audit-reminders.ts";
import type { Tone } from "./dunning.ts";

const fmtMoney = (n: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);

const fmtDate = (d: Date | null) =>
  d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export type RenderInvoice = {
  number: string | null;
  kind: string;
  currency: string;
  total: number;
  balance: number;
  dueDate: Date | null;
  organizationName: string;
  cycleReference: string;
  /** The certification body asking to be paid, from Settings → Certification body. */
  issuerName: string;
  issuerFooter: string;
};

export type Rendered = { subject: string; bodyHtml: string };

/** Who the email is from, once, at the top and the foot. */
type Sender = { name: string; footer: string };

/**
 * Only the booking emails fall back to this. Anything carrying a figure names
 * the configured certification body instead, because that is who is owed.
 */
const HOUSE: Sender = { name: "IINONE", footer: "Certification body accredited to ISO/IEC 17021-1" };

const senderOf = (inv: RenderInvoice): Sender => ({ name: inv.issuerName, footer: inv.issuerFooter });

/** `cta` is the one button an email is allowed: pay, or manage a booking. */
const shell = (
  title: string,
  body: string,
  cta?: { label: string; url: string },
  from: Sender = HOUSE,
) => `
<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1c1b1f">
  <div style="font-family:ui-monospace,monospace;font-size:18px;letter-spacing:.2em;padding-bottom:16px;border-bottom:2px solid #1c1b1f">${from.name}</div>
  <h1 style="font-size:18px;margin:24px 0 12px">${title}</h1>
  ${body}
  ${
    cta
      ? `<p style="margin:28px 0"><a href="${cta.url}" style="background:#1c1b1f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${cta.label}</a></p>`
      : ""
  }
  <p style="font-size:12px;color:#6b6b6b;margin-top:32px;border-top:1px solid #e0e0e0;padding-top:16px">
    ${from.footer}
  </p>
</div>`.trim();

const table = (rows: [string, string][]) => `
<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0">
  ${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#6b6b6b">${k}</td><td style="padding:6px 0;text-align:right;font-variant-numeric:tabular-nums">${v}</td></tr>`,
    )
    .join("")}
</table>`;

/** The document itself, sent when an invoice or credit note is issued. */
export function renderInvoiceEmail(inv: RenderInvoice, payUrl?: string): Rendered {
  const credit = inv.kind === "CREDIT_NOTE";
  const ref = inv.number ?? "(draft)";

  const subject = credit
    ? `Credit note ${ref} from ${inv.issuerName}`
    : `Invoice ${ref} from ${inv.issuerName} — ${fmtMoney(inv.total, inv.currency)}`;

  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${inv.organizationName},</p>
    <p style="font-size:14px;line-height:1.6">
      ${
        credit
          ? `Please find attached credit note <strong>${ref}</strong>, raised against your certification file ${inv.cycleReference}.`
          : `Please find attached invoice <strong>${ref}</strong> for certification services under file ${inv.cycleReference}.`
      }
    </p>
    ${table([
      [credit ? "Credit note" : "Invoice", ref],
      ["File", inv.cycleReference],
      [credit ? "Credited" : "Amount", fmtMoney(Math.abs(inv.total), inv.currency)],
      ...(credit ? [] : ([["Due", fmtDate(inv.dueDate)]] as [string, string][])),
    ])}`;

  const cta = credit || !payUrl ? undefined : { label: "Pay this invoice", url: payUrl };
  return { subject, bodyHtml: shell(credit ? "Credit note" : "Invoice", body, cta, senderOf(inv)) };
}

const TONE_COPY: Record<Tone, (inv: RenderInvoice) => string> = {
  notice: (inv) =>
    `This is a courtesy reminder that invoice <strong>${inv.number}</strong> falls due on ${fmtDate(inv.dueDate)}. If payment is already in hand, please disregard this note.`,
  chase: (inv) =>
    `Our records show invoice <strong>${inv.number}</strong> remains unpaid and fell due on ${fmtDate(inv.dueDate)}. We would be grateful for settlement, or a note of when we can expect it.`,
  final: (inv) =>
    `Invoice <strong>${inv.number}</strong> fell due on ${fmtDate(inv.dueDate)} and remains outstanding. Please treat this as a final reminder and contact us if there is a difficulty we should know about.`,
};

/**
 * A dunning email. The subject template comes from the step so the sequence's
 * escalation is visible in one place in `dunning.ts` rather than spread here.
 */
export function renderReminderEmail(
  inv: RenderInvoice,
  step: { subject: string; tone: Tone },
  payUrl?: string,
): Rendered {
  const subject = step.subject
    .replace("{number}", inv.number ?? "")
    .replace("{dueDate}", fmtDate(inv.dueDate));

  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${inv.organizationName},</p>
    <p style="font-size:14px;line-height:1.6">${TONE_COPY[step.tone](inv)}</p>
    ${table([
      ["Invoice", inv.number ?? ""],
      ["File", inv.cycleReference],
      ["Invoice total", fmtMoney(inv.total, inv.currency)],
      ["Outstanding", fmtMoney(inv.balance, inv.currency)],
      ["Due", fmtDate(inv.dueDate)],
    ])}`;

  return {
    subject,
    bodyHtml: shell(
      "Payment reminder",
      body,
      payUrl ? { label: "Pay this invoice", url: payUrl } : undefined,
      senderOf(inv),
    ),
  };
}

/** Sent when money lands, so the client has something to file. */
export function renderReceiptEmail(inv: RenderInvoice, amount: number): Rendered {
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${inv.organizationName},</p>
    <p style="font-size:14px;line-height:1.6">
      Thank you — we have received ${fmtMoney(amount, inv.currency)} against invoice
      <strong>${inv.number}</strong>.
    </p>
    ${table([
      ["Invoice", inv.number ?? ""],
      ["Received", fmtMoney(amount, inv.currency)],
      ["Remaining balance", fmtMoney(inv.balance, inv.currency)],
    ])}`;

  return {
    subject: `Payment received — invoice ${inv.number}`,
    bodyHtml: shell("Payment received", body, undefined, senderOf(inv)),
  };
}

export type RenderAppointment = {
  title: string;
  kindLabel: string;
  /** Already formatted in the recipient's own zone. */
  when: string;
  zone: string;
  durationMins: number;
  location: string;
  withWhom: string;
  contactName: string;
};

/**
 * Confirmation for a booking made through a shared link. The manage URL is the
 * booker's only handle on the meeting — they have no account — so it carries
 * the whole cancel-and-rebook journey.
 */
export function renderAppointmentEmail(
  appt: RenderAppointment,
  manageUrl?: string,
  cancelled = false,
): Rendered {
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${appt.contactName || "colleague"},</p>
    <p style="font-size:14px;line-height:1.6">
      ${
        cancelled
          ? `Your ${appt.kindLabel.toLowerCase()} on ${appt.when} has been cancelled. Nothing further is needed — book again whenever it suits you.`
          : `Your ${appt.kindLabel.toLowerCase()} with IINONE is confirmed. We look forward to speaking with you.`
      }
    </p>
    ${table([
      ["What", appt.title || appt.kindLabel],
      ["When", appt.when],
      ["Timezone", appt.zone],
      ["Lasting", `${appt.durationMins} minutes`],
      ...(appt.location ? ([["Where", appt.location]] as [string, string][]) : []),
      ...(appt.withWhom ? ([["With", appt.withWhom]] as [string, string][]) : []),
    ])}`;

  return {
    subject: cancelled
      ? `Cancelled — ${appt.kindLabel.toLowerCase()} on ${appt.when}`
      : `Confirmed — ${appt.kindLabel.toLowerCase()} on ${appt.when}`,
    bodyHtml: shell(
      cancelled ? "Appointment cancelled" : "Appointment confirmed",
      body,
      manageUrl && !cancelled ? { label: "Reschedule or cancel", url: manageUrl } : undefined,
    ),
  };
}

export type RenderAuditNotice = {
  organizationName: string;
  cycleReference: string;
  /** e.g. "Surveillance audit 1". */
  label: string;
  dueDate: Date;
  /** The days already agreed, in date order. Empty until they are. */
  days: { date: Date; days: number; site: string }[];
  issuerName: string;
  issuerFooter: string;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const fmtDay = (d: Date) =>
  d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

const NOTICE_COPY: Record<NoticeKey, { subject: string; lead: (a: RenderAuditNotice) => string }> = {
  M6: {
    subject: "six months to plan",
    lead: (a) =>
      `Your ${a.label.toLowerCase()} is due to be completed by <strong>${fmtDate(a.dueDate)}</strong>. We are writing six months ahead so you can plan around it. If particular weeks suit you, or do not, let us know and we will work around them.`,
  },
  M3: {
    subject: "three months to go",
    lead: (a) =>
      `Your ${a.label.toLowerCase()} is three months away, due by <strong>${fmtDate(a.dueDate)}</strong>. ${a.days.length ? "The dates below are agreed." : "If dates are not yet agreed, please reply so we can book the audit team."}`,
  },
  M1: {
    subject: "one month to go",
    lead: (a) =>
      `Your ${a.label.toLowerCase()} is one month away. Please make sure the people, records and sites the auditors will need are available on the days below.`,
  },
  W1: {
    subject: "next week",
    lead: (a) =>
      `A final note before your ${a.label.toLowerCase()}. The audit team will send the audit plan separately; if anything has changed on your side, tell us now so the visit can go ahead as planned.`,
  },
};

/**
 * Advance notice of an audit. Days are listed one by one because they need not
 * be consecutive: five audit days can sit across two weeks and several sites.
 */
export function renderAuditNoticeEmail(a: RenderAuditNotice, step: NoticeKey, portalUrl?: string): Rendered {
  const total = a.days.reduce((n, d) => n + d.days, 0);
  const days = a.days.length
    ? `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 16px">
  ${a.days
    .map(
      (d) =>
        `<tr><td style="padding:6px 0;border-top:1px solid #e0e0e0">${fmtDay(d.date)}</td><td style="padding:6px 0;border-top:1px solid #e0e0e0;color:#6b6b6b">${esc(d.site || "Remote / to be confirmed")}</td><td style="padding:6px 0;border-top:1px solid #e0e0e0;text-align:right;font-variant-numeric:tabular-nums">${d.days} day${d.days === 1 ? "" : "s"}</td></tr>`,
    )
    .join("")}
</table>`
    : "";

  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${esc(a.organizationName)},</p>
    <p style="font-size:14px;line-height:1.6">${NOTICE_COPY[step].lead(a)}</p>
    ${table([
      ["Audit", esc(a.label)],
      ["File", esc(a.cycleReference)],
      ["Complete by", fmtDate(a.dueDate)],
      ["Dates", a.days.length ? `${total} audit day${total === 1 ? "" : "s"}` : "To be agreed"],
    ])}
    ${days}`;

  return {
    subject: `${a.label} due by ${fmtDate(a.dueDate)} — ${NOTICE_COPY[step].subject}`,
    bodyHtml: shell(
      "Audit notice",
      body,
      portalUrl ? { label: "View in your portal", url: portalUrl } : undefined,
      { name: a.issuerName, footer: a.issuerFooter },
    ),
  };
}
