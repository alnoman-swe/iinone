/**
 * When to chase an unpaid invoice, and what to say.
 *
 * Pure rules over a date and a list of what has already been sent. The
 * scheduler that calls this holds no state of its own: which steps have fired
 * is recorded in the Reminder table, whose unique constraint on
 * (invoiceId, step) means a double-run cannot chase a client twice.
 */

import type { InvoiceStatus } from "./invoice.ts";

const DAY = 86_400_000;

export type Tone = "notice" | "chase" | "final";

export type Step = {
  key: string;
  /** Days relative to the due date. Negative is before it. */
  offsetDays: number;
  subject: string;
  tone: Tone;
};

export const STEPS: Step[] = [
  {
    key: "BEFORE_7",
    offsetDays: -7,
    subject: "Invoice {number} falls due on {dueDate}",
    tone: "notice",
  },
  {
    key: "ON_DUE",
    offsetDays: 0,
    subject: "Invoice {number} is due today",
    tone: "notice",
  },
  {
    key: "AFTER_7",
    offsetDays: 7,
    subject: "Invoice {number} is now overdue",
    tone: "chase",
  },
  {
    key: "AFTER_30",
    offsetDays: 30,
    subject: "Invoice {number} is 30 days overdue",
    tone: "chase",
  },
  {
    key: "AFTER_60",
    offsetDays: 60,
    subject: "Invoice {number}: 60 days overdue — final notice",
    tone: "final",
  },
];

/** Statuses that can still be chased. Everything else ends the sequence. */
const CHASEABLE: InvoiceStatus[] = ["ISSUED", "OVERDUE", "PART_PAID"];

/**
 * Which steps are due right now and have not already gone out.
 *
 * A payment landing mid-sequence silently ends the chase: PAID is not
 * chaseable, so the remaining steps simply never come due. Nothing has to be
 * cancelled, which is one fewer thing to get wrong.
 */
export function dueSteps(
  invoice: { dueDate: Date | null },
  status: InvoiceStatus,
  alreadySent: string[],
  now: Date = new Date(),
): Step[] {
  if (!invoice.dueDate) return [];
  if (!CHASEABLE.includes(status)) return [];

  const sent = new Set(alreadySent);
  const due = invoice.dueDate.getTime();

  return STEPS.filter(
    (s) => !sent.has(s.key) && now.getTime() >= due + s.offsetDays * DAY,
  );
}

/**
 * The last step whose moment has passed, or null. Used to chase once per run
 * rather than firing four emails at a client whose invoice has been ignored
 * for two months and who has never been written to before.
 */
export function nextStep(
  invoice: { dueDate: Date | null },
  status: InvoiceStatus,
  alreadySent: string[],
  now: Date = new Date(),
): Step | null {
  const due = dueSteps(invoice, status, alreadySent, now);
  return due.length ? due[due.length - 1] : null;
}
