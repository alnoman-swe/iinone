/**
 * Invoice money and status, with no Prisma in sight.
 *
 * Two rules carried over from the rest of the codebase and worth stating
 * because everything here depends on them:
 *
 *  1. Money is multiplied in exactly one place. A line stores qty and unit;
 *     the amount is derived here and nowhere else, so a stored total can never
 *     drift from the lines that justify it.
 *
 *  2. Paid state is derived, never stored. The Invoice row carries only the
 *     lifecycle (DRAFT, ISSUED, VOID). Whether it is paid, part paid or overdue
 *     is computed from its payments and its due date every time it is asked
 *     for — the same trick schedule.ts plays with surveillance dates, and for
 *     the same reason: a badge that is computed cannot disagree with the money.
 */

import { money, type FeeSchedule } from "./manday/fees.ts";

/** Standard payment terms. Due date is issue date plus this. */
export const PAYMENT_TERMS_DAYS = 30;

/**
 * The stem of a document number, from the prefix typed in settings. Humans type
 * a trailing separator ("GRS-"); the number formats supply their own, so it is
 * stripped here rather than in each caller. Invoices and certificates share it,
 * so a certification body's mark is set once and appears on both series.
 */
export const numberHead = (prefix: string, fallback: string) =>
  prefix.replace(/[^A-Za-z0-9]+$/, "") || fallback;

/**
 * Rounding leaves fractions of a cent behind. Anything inside half a cent of
 * settled counts as settled, or an invoice sits open forever owing 0.004.
 */
const SETTLED_TOLERANCE = 0.005;

const DAY = 86_400_000;

export type LineInput = {
  label: string;
  qty: number;
  unit: number;
  taxRate: number;
  taxLabel?: string;
};

export type PaymentInput = { amount: number };

export type TaxBand = { rate: number; label: string; base: number; tax: number };

export type Totals = {
  subtotal: number;
  /** One band per distinct rate, so a mixed-rate invoice can show its working. */
  taxByRate: TaxBand[];
  tax: number;
  total: number;
  paid: number;
  balance: number;
  /** Total converted to the organisation's base currency at the frozen rate. */
  baseTotal: number;
};

const amountOf = (l: LineInput) => money(l.qty * l.unit);

/**
 * Tax is summed per rate band rather than per line, then rounded once. Rounding
 * each line's tax separately and adding those up drifts by a cent or two on a
 * long invoice, which is the kind of thing a client's accounts department
 * writes to you about.
 */
export function totals(
  lines: LineInput[],
  payments: PaymentInput[] = [],
  fxRate = 1,
): Totals {
  const subtotal = money(lines.reduce((sum, l) => sum + amountOf(l), 0));

  const bands = new Map<number, TaxBand>();
  for (const l of lines) {
    if (!l.taxRate) continue;
    const band = bands.get(l.taxRate) ?? {
      rate: l.taxRate,
      label: l.taxLabel || "Tax",
      base: 0,
      tax: 0,
    };
    band.base += amountOf(l);
    bands.set(l.taxRate, band);
  }

  const taxByRate = [...bands.values()]
    .map((b) => ({ ...b, base: money(b.base), tax: money(b.base * (b.rate / 100)) }))
    .sort((a, b) => a.rate - b.rate);

  const tax = money(taxByRate.reduce((sum, b) => sum + b.tax, 0));
  const total = money(subtotal + tax);
  const paid = money(payments.reduce((sum, p) => sum + p.amount, 0));

  return {
    subtotal,
    taxByRate,
    tax,
    total,
    paid,
    balance: money(total - paid),
    baseTotal: money(total * fxRate),
  };
}

export type InvoiceStatus =
  | "DRAFT"
  | "ISSUED"
  | "OVERDUE"
  | "PART_PAID"
  | "PAID"
  | "VOID";

export type StatusInput = {
  status: string;
  issueDate: Date | null;
  dueDate: Date | null;
};

/**
 * Precedence is deliberate and tested.
 *
 * OVERDUE is checked BEFORE PART_PAID: a half-paid invoice that is three weeks
 * late is a collections problem, and calling it "part paid" hides it from the
 * one screen that exists to find it. A credit note (negative total) is never
 * overdue — nobody chases a refund they owe.
 */
/** `today` is the office's calendar date (`todayIn(bodyZone)`): due today is not yet overdue. */
export function statusOf(inv: StatusInput, t: Totals, today: Date): InvoiceStatus {
  if (inv.status === "VOID") return "VOID";
  if (inv.status === "DRAFT" || !inv.issueDate) return "DRAFT";
  // Before the PAID check, not after: a credit note's total is negative, so its
  // balance is negative too, and it would otherwise report itself as paid the
  // moment it was issued. Nothing is owed on a credit note in either direction.
  if (t.total < 0) return "ISSUED";
  if (t.balance <= SETTLED_TOLERANCE) return "PAID";
  if (inv.dueDate && inv.dueDate.getTime() < today.getTime()) return "OVERDUE";
  if (t.paid > 0) return "PART_PAID";
  return "ISSUED";
}

/**
 * A document that represents real money owed. Drafts are not receivables — they
 * are unissued intent — and voids never were. Every figure on the receivables
 * register goes through this.
 */
export const isLive = (status: InvoiceStatus) => status !== "DRAFT" && status !== "VOID";

/** Whole days a document is past its due date. 0 when not yet due. */
export function daysOverdue(dueDate: Date | null, today: Date): number {
  if (!dueDate) return 0;
  return Math.max(0, Math.floor((today.getTime() - dueDate.getTime()) / DAY));
}

export const dueDateFrom = (issueDate: Date, terms = PAYMENT_TERMS_DAYS) =>
  new Date(issueDate.getTime() + terms * DAY);

// --------------------------------------------------------------- generation

export type DraftLine = LineInput & { order: number };

export type DraftInvoice = {
  title: string;
  currency: string;
  scheduleYear: number;
  scheduleStage: string;
  lines: DraftLine[];
};

/**
 * One draft per row of the approved fee schedule, its lines lifted straight
 * from computeFees. The figures are copied rather than referenced on purpose:
 * once issued, an invoice is the record of what was billed, and must not
 * silently restate itself if someone later revises the APR behind it.
 */
export function draftsFromSchedule(fees: FeeSchedule, defaultTaxRate = 0, taxLabel = "VAT"): DraftInvoice[] {
  return fees.years.map((y) => ({
    title: `Year ${y.year} — ${y.label}`,
    currency: fees.currency,
    scheduleYear: y.year,
    scheduleStage: y.stage,
    lines: y.lines.map((l, i) => ({
      order: i,
      label: l.label,
      qty: l.qty,
      unit: l.unit,
      taxRate: defaultTaxRate,
      taxLabel,
    })),
  }));
}

/**
 * A credit note is the invoice mirrored and negated. Quantities go negative
 * rather than unit prices, so the unit price still reads as the price that was
 * charged — which is what someone reconciling the two documents is looking for.
 */
export function creditNoteFrom(
  invoice: { number: string | null; currency: string; title: string },
  lines: LineInput[],
): DraftInvoice {
  return {
    title: `Credit note for ${invoice.number ?? invoice.title}`,
    currency: invoice.currency,
    scheduleYear: 0,
    scheduleStage: "",
    lines: lines.map((l, i) => ({
      order: i,
      label: l.label,
      qty: -Math.abs(l.qty),
      unit: l.unit,
      taxRate: l.taxRate,
      taxLabel: l.taxLabel,
    })),
  };
}

// ------------------------------------------------------------------- ageing

export type AgeingRow = { balance: number; dueDate: Date | null };

export type AgeingBucket = { key: string; label: string; count: number; amount: number };

const BUCKETS: { key: string; label: string; upTo: number }[] = [
  { key: "CURRENT", label: "Not yet due", upTo: 0 },
  { key: "D1_30", label: "1–30 days", upTo: 30 },
  { key: "D31_60", label: "31–60 days", upTo: 60 },
  { key: "D60_PLUS", label: "60+ days", upTo: Infinity },
];

/**
 * Standard receivables ageing. `upTo` is inclusive, so an invoice exactly 30
 * days late lands in 1–30 and exactly 31 lands in 31–60.
 */
export function ageing(rows: AgeingRow[], today: Date): AgeingBucket[] {
  const out = BUCKETS.map((b) => ({ key: b.key, label: b.label, count: 0, amount: 0 }));

  for (const row of rows) {
    if (row.balance <= SETTLED_TOLERANCE) continue;
    const days = daysOverdue(row.dueDate, today);
    const i = BUCKETS.findIndex((b) => days <= b.upTo);
    out[i].count += 1;
    out[i].amount = money(out[i].amount + row.balance);
  }

  return out;
}

export type ReceivableRow = {
  kind: string;
  total: number;
  paid: number;
  balance: number;
  overdue: boolean;
};

/**
 * The four figures at the top of the receivables register.
 *
 * Credit notes are excluded, and that exclusion belongs here rather than in the
 * pages that call this. Issuing a credit note posts an OFFSET payment against
 * its parent, so the credit is ALREADY reflected in that invoice's `paid`.
 * Counting the note's own negative balance as well subtracts it twice, which
 * showed up as an outstanding total lower than the overdue total — an
 * arithmetic impossibility that a caller could reintroduce simply by forgetting
 * to filter. It cannot be forgotten here.
 *
 * `settled` therefore covers cash and credit alike; it is not a cash figure.
 */
export function receivables(rows: ReceivableRow[]) {
  const invoices = rows.filter((r) => r.kind !== "CREDIT_NOTE");
  const sum = (pick: (r: ReceivableRow) => number) =>
    money(invoices.reduce((acc, r) => acc + pick(r), 0));

  return {
    billed: sum((r) => r.total),
    settled: sum((r) => r.paid),
    outstanding: sum((r) => r.balance),
    overdue: money(invoices.filter((r) => r.overdue).reduce((acc, r) => acc + r.balance, 0)),
  };
}
