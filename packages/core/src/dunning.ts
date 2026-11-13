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

/**
 * The same sequence with the certification body's own offsets applied. Only the
 * timing is configurable: the keys stay fixed, because a sent reminder is
 * recorded against its key and re-keying the sequence would re-send history.
 *
 * Anything malformed falls back to STEPS. A bad settings row must not turn the
 * chase off silently — an invoice that stops being chased is money lost, and
 * nobody would see an exception.
 */
export function stepsFrom(offsetsJson: string): Step[] {
  if (!offsetsJson.trim()) return STEPS;

  try {
    const offsets: unknown = JSON.parse(offsetsJson);
    if (!Array.isArray(offsets) || offsets.length !== STEPS.length) return STEPS;
    if (!offsets.every((o) => typeof o === "number" && Number.isFinite(o))) return STEPS;
    // Out of order, a final demand could precede its own first notice.
    if (!offsets.every((o, i) => i === 0 || o > offsets[i - 1])) return STEPS;

    return STEPS.map((s, i) => ({ ...s, offsetDays: offsets[i] as number }));
  } catch {
    return STEPS;
  }
}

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
  /** The office's calendar date (`todayIn(bodyZone)`), not the current instant. */
  now: Date,
  steps: Step[] = STEPS,
): Step[] {
  if (!invoice.dueDate) return [];
  if (!CHASEABLE.includes(status)) return [];

  const sent = new Set(alreadySent);
  const due = invoice.dueDate.getTime();

  return steps.filter(
    (s) => !sent.has(s.key) && now.getTime() >= due + s.offsetDays * DAY,
  );
}

/**
 * The one step to send now, or null.
 *
 * Two rules, and the second is easy to get wrong. The first: send only the most
 * advanced step whose moment has passed, so an invoice nobody has chased in two
 * months gets one final notice rather than four emails at once.
 *
 * The second: a step is spent once any step at or beyond its point in the
 * sequence has gone out. Without this, that neglected invoice sends AFTER_60 on
 * the first sweep, then finds AFTER_30 still unsent and sends that on the next
 * one, then AFTER_7 — walking backwards through the sequence and escalating in
 * reverse. The burst is not prevented, only spread out, which is worse: the
 * client reads a final notice and then a polite reminder for the same debt.
 */
export function nextStep(
  invoice: { dueDate: Date | null },
  status: InvoiceStatus,
  alreadySent: string[],
  /** The office's calendar date (`todayIn(bodyZone)`), not the current instant. */
  now: Date,
  steps: Step[] = STEPS,
): Step | null {
  const due = dueSteps(invoice, status, alreadySent, now, steps);
  if (!due.length) return null;

  const latest = due[due.length - 1];
  const sentOffsets = steps.filter((s) => alreadySent.includes(s.key)).map((s) => s.offsetDays);
  const furthestSent = sentOffsets.length ? Math.max(...sentOffsets) : -Infinity;

  return latest.offsetDays > furthestSent ? latest : null;
}
