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
  d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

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

/** Anything a person typed (org names, body names, footers) is escaped before it meets HTML. */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Who the email is from, once, at the top and the foot. */
type Sender = { name: string; footer: string };

const senderOf = (inv: RenderInvoice): Sender => ({ name: inv.issuerName, footer: inv.issuerFooter });

/** `cta` is the one button an email is allowed: pay, or manage a booking. */
const shell = (
  title: string,
  body: string,
  cta: { label: string; url: string } | undefined,
  from: Sender,
) => `
<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:560px;margin:0 auto;color:#1c1b1f">
  <div style="font-family:ui-monospace,monospace;font-size:18px;letter-spacing:.2em;padding-bottom:16px;border-bottom:2px solid #1c1b1f">${esc(from.name)}</div>
  <h1 style="font-size:18px;margin:24px 0 12px">${esc(title)}</h1>
  ${body}
  ${
    cta
      ? `<p style="margin:28px 0"><a href="${esc(cta.url)}" style="background:#1c1b1f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">${esc(cta.label)}</a></p>`
      : ""
  }
  <p style="font-size:12px;color:#6b6b6b;margin-top:32px;border-top:1px solid #e0e0e0;padding-top:16px">
    ${esc(from.footer)}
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
    <p style="font-size:14px;line-height:1.6">Dear ${esc(inv.organizationName)},</p>
    <p style="font-size:14px;line-height:1.6">
      ${
        credit
          ? `Please find attached credit note <strong>${ref}</strong>, raised against your certification file ${esc(inv.cycleReference)}.`
          : `Please find attached invoice <strong>${ref}</strong> for certification services under file ${esc(inv.cycleReference)}.`
      }
    </p>
    ${table([
      [credit ? "Credit note" : "Invoice", ref],
      ["File", esc(inv.cycleReference)],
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
    <p style="font-size:14px;line-height:1.6">Dear ${esc(inv.organizationName)},</p>
    <p style="font-size:14px;line-height:1.6">${TONE_COPY[step.tone](inv)}</p>
    ${table([
      ["Invoice", inv.number ?? ""],
      ["File", esc(inv.cycleReference)],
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
    <p style="font-size:14px;line-height:1.6">Dear ${esc(inv.organizationName)},</p>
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
  /** The certification body the meeting is with; never the platform. */
  issuerName: string;
  issuerFooter: string;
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
    <p style="font-size:14px;line-height:1.6">Dear ${esc(appt.contactName || "colleague")},</p>
    <p style="font-size:14px;line-height:1.6">
      ${
        cancelled
          ? `Your ${appt.kindLabel.toLowerCase()} on ${appt.when} has been cancelled. Nothing further is needed — book again whenever it suits you.`
          : `Your ${appt.kindLabel.toLowerCase()} with ${esc(appt.issuerName)} is confirmed. We look forward to speaking with you.`
      }
    </p>
    ${table([
      ["What", esc(appt.title || appt.kindLabel)],
      ["When", appt.when],
      ["Timezone", esc(appt.zone)],
      ["Lasting", `${appt.durationMins} minutes`],
      ...(appt.location ? ([["Where", esc(appt.location)]] as [string, string][]) : []),
      ...(appt.withWhom ? ([["With", esc(appt.withWhom)]] as [string, string][]) : []),
    ])}`;

  return {
    subject: cancelled
      ? `Cancelled — ${appt.kindLabel.toLowerCase()} on ${appt.when}`
      : `Confirmed — ${appt.kindLabel.toLowerCase()} on ${appt.when}`,
    bodyHtml: shell(
      cancelled ? "Appointment cancelled" : "Appointment confirmed",
      body,
      manageUrl && !cancelled ? { label: "Reschedule or cancel", url: manageUrl } : undefined,
      { name: appt.issuerName, footer: appt.issuerFooter },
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

// ------------------------------------------------------------- audit plan

export type RenderAuditPlan = {
  organizationName: string;
  cycleReference: string;
  /** "Surveillance audit", "Recertification audit". */
  label: string;
  dates: string;
  team: { name: string; role: string }[];
  issuerName: string;
  issuerFooter: string;
};

/**
 * The plan goes to the client before the audit, with the team named and the
 * right to object stated (ISO 17021-1 §9.2.3.4, §9.2.3.5).
 */
export function renderAuditPlanEmail(p: RenderAuditPlan, portalUrl?: string): Rendered {
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${esc(p.organizationName)},</p>
    <p style="font-size:14px;line-height:1.6">The plan for your ${esc(p.label.toLowerCase())} is ready. It sets out the objectives, scope and criteria of the audit, the timetable, and the audit team. Please read it and agree it in your portal, or tell us what needs to change.</p>
    ${table([
      ["Audit", esc(p.label)],
      ["File", esc(p.cycleReference)],
      ["Dates", esc(p.dates || "As set out in the plan")],
    ])}
    <p style="font-size:14px;line-height:1.6;margin-bottom:4px"><strong>Audit team</strong></p>
    <ul style="font-size:14px;line-height:1.6;margin-top:0">${p.team.map((t) => `<li>${esc(t.name)} — ${esc(t.role)}</li>`).join("")}</ul>
    <p style="font-size:14px;line-height:1.6">You may object to any member of the audit team. If you do, give your reason in the portal before the audit and we will reconsider the team.</p>`;
  return {
    subject: `Audit plan for your ${p.label.toLowerCase()} — please review and agree`,
    bodyHtml: shell("Audit plan", body, portalUrl ? { label: "Review and agree the plan", url: portalUrl } : undefined, {
      name: p.issuerName,
      footer: p.issuerFooter,
    }),
  };
}

// ---------------------------------------------------------- certificate expiry

export type RenderExpiry = {
  organizationName: string;
  certificateNumber: string;
  expiredOn: Date;
  restoreBy: Date;
  issuerName: string;
  issuerFooter: string;
};

/**
 * ISO 17021-1 §9.6.3.2.4: when recertification is not completed in time, the
 * client is told and the consequences explained.
 */
export function renderExpiryEmail(e: RenderExpiry, portalUrl?: string): Rendered {
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${esc(e.organizationName)},</p>
    <p style="font-size:14px;line-height:1.6">Certificate <strong>${esc(e.certificateNumber)}</strong> expired on ${fmtDate(e.expiredOn)} because recertification was not completed before that date. From today it is not valid, and it must not be used or referred to in your marketing or documents.</p>
    <p style="font-size:14px;line-height:1.6">If the outstanding recertification activities are completed by <strong>${fmtDate(e.restoreBy)}</strong>, we can restore the certificate, keeping its original cycle dates. After that date, certification starts again from at least a Stage 2 audit.</p>`;
  return {
    subject: `Certificate ${e.certificateNumber} has expired`,
    bodyHtml: shell("Certificate expired", body, portalUrl ? { label: "View in your portal", url: portalUrl } : undefined, {
      name: e.issuerName,
      footer: e.issuerFooter,
    }),
  };
}

// ------------------------------------------------------ appeals and complaints

export type CaseStep = "RECEIVED" | "UPDATE" | "DECIDED" | "CLOSED" | "REFERRAL";

export type RenderCase = {
  reference: string;
  /** APPEAL | COMPLAINT */
  kind: string;
  subject: string;
  /** Who the letter is to: the person who raised it, or the client it concerns. */
  recipientName: string;
  /** The update, the decision with its reasons, or the closing note. */
  message?: string;
  /** Upheld, not upheld… shown on the decision. */
  outcomeLabel?: string;
  issuerName: string;
  issuerFooter: string;
};

const CASE_COPY: Record<CaseStep, { title: string; subject: (c: RenderCase) => string; lead: (c: RenderCase) => string }> = {
  RECEIVED: {
    title: "We have received it",
    subject: (c) => `${c.reference}: we have received your ${noun(c)}`,
    lead: (c) =>
      `Thank you. Your ${noun(c)} has been recorded as <strong>${esc(c.reference)}</strong>. It will be handled by someone who was not involved in the matter it concerns, and we will keep you informed of progress and of the outcome. Please quote the reference if you write to us about it.`,
  },
  UPDATE: {
    title: "Progress update",
    subject: (c) => `${c.reference}: progress on your ${noun(c)}`,
    lead: (c) => `Here is an update on your ${noun(c)} <strong>${esc(c.reference)}</strong>.`,
  },
  DECIDED: {
    title: "Our decision",
    subject: (c) => `${c.reference}: our decision`,
    lead: (c) =>
      `We have reached a decision on your ${noun(c)} <strong>${esc(c.reference)}</strong>. It was taken by someone not previously involved in the matter.`,
  },
  CLOSED: {
    title: "This matter is now closed",
    subject: (c) => `${c.reference}: closed`,
    lead: (c) =>
      `This is our formal notice that the handling of your ${noun(c)} <strong>${esc(c.reference)}</strong> has ended. Thank you for raising it with us.`,
  },
  REFERRAL: {
    title: "A complaint about your certified system",
    subject: (c) => `${c.reference}: a complaint concerning your certification`,
    lead: () =>
      `We have received a complaint that concerns your certified management system. As your certification body we are required to refer it to you (ISO/IEC 17021-1 §9.8.4). Please review it, consider whether your management system is working as intended, and tell us what you find and any action you take.`,
  },
};

const noun = (c: RenderCase) => (c.kind === "APPEAL" ? "appeal" : "complaint");

/** Every letter of the appeals and complaints process, one shape. */
export function renderCaseEmail(c: RenderCase, step: CaseStep, portalUrl?: string): Rendered {
  const copy = CASE_COPY[step];
  const message = c.message?.trim()
    ? `<div style="font-size:14px;line-height:1.6;border-left:3px solid #1c1b1f;padding:4px 0 4px 12px;margin:16px 0;white-space:pre-wrap">${esc(c.message.trim())}</div>`
    : "";
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${esc(c.recipientName || "Sir or Madam")},</p>
    <p style="font-size:14px;line-height:1.6">${copy.lead(c)}</p>
    ${table([
      ["Reference", esc(c.reference)],
      ["Type", c.kind === "APPEAL" ? "Appeal" : "Complaint"],
      ["Subject", esc(c.subject)],
      ...(c.outcomeLabel ? ([["Outcome", esc(c.outcomeLabel)]] as [string, string][]) : []),
    ])}
    ${message}`;
  return {
    subject: copy.subject(c),
    bodyHtml: shell(copy.title, body, portalUrl ? { label: "View in your portal", url: portalUrl } : undefined, {
      name: c.issuerName,
      footer: c.issuerFooter,
    }),
  };
}

// ------------------------------------------------------------ sign-in links

export type RenderAuthLink = {
  recipientName: string;
  /** INVITE: a new staff member or portal client. RESET: a forgotten password. */
  kind: "INVITE" | "RESET";
  issuerName: string;
  issuerFooter: string;
};

/**
 * Invite and password-reset letters. Sent under the body's own name, like
 * every other email: a body's client should never learn which platform it runs on.
 */
export function renderAuthEmail(a: RenderAuthLink, url: string): Rendered {
  const invite = a.kind === "INVITE";
  const body = `
    <p style="font-size:14px;line-height:1.6">Dear ${esc(a.recipientName || "colleague")},</p>
    <p style="font-size:14px;line-height:1.6">${
      invite
        ? `${esc(a.issuerName)} has set up an account for you. Choose a password to sign in.`
        : `We received a request to reset your password. If it was not you, ignore this email and nothing will change.`
    }</p>
    <p style="font-size:13px;line-height:1.6;color:#6b6b6b">The link works once and expires ${invite ? "in 7 days" : "in an hour"}.</p>`;
  return {
    subject: invite ? `${a.issuerName} has invited you to sign in` : `Reset your ${a.issuerName} password`,
    bodyHtml: shell(invite ? "Your account is ready" : "Reset your password", body, {
      label: invite ? "Set your password" : "Choose a new password",
      url,
    }, { name: a.issuerName, footer: a.issuerFooter }),
  };
}

// ------------------------------------------------------------- staff handoffs

export type RenderHandoff = {
  recipientName: string;
  clientName: string;
  cycleReference: string;
  /** The stage the cycle has just reached, in words. */
  stage: string;
  /** What can be done from here, e.g. "Technical review passed". */
  actions: string[];
  /** Who moved it. Blank for the client or a scheduled sweep. */
  movedBy: string;
  issuerName: string;
  issuerFooter: string;
};

/** To a colleague: a file has reached the stage your role acts on. */
export function renderHandoffEmail(h: RenderHandoff, url?: string): Rendered {
  const first = h.recipientName.trim().split(/\s+/)[0] ?? "";
  const body = `
    <p style="font-size:14px;line-height:1.6">${first ? `${esc(first)}, ` : ""}<strong>${esc(h.clientName)}</strong> (${esc(h.cycleReference)}) has reached <strong>${esc(h.stage)}</strong>${h.movedBy ? `, moved there by ${esc(h.movedBy)}` : ""}. It is now waiting on your role.</p>
    ${h.actions.length ? `<p style="font-size:14px;line-height:1.6">Next: ${h.actions.map(esc).join(" · ")}.</p>` : ""}`;
  return {
    subject: `${h.clientName}: ${h.stage} — waiting on you`,
    bodyHtml: shell("A file is waiting on you", body, url ? { label: "Open the file", url } : undefined, {
      name: h.issuerName,
      footer: h.issuerFooter,
    }),
  };
}
