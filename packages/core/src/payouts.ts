/**
 * What the body owes its people: auditors by the day, reviewers by the review,
 * business development by commission on money actually received. Pure: the API
 * hands in completed work and rates, this returns the ledger lines not yet
 * raised. Each line has a source key, so running it twice raises nothing new.
 *
 * Like an invoice line, a line's amount is qty × rate and is never stored.
 */

export const EARNING_KINDS = {
  AUDIT: "Audit days",
  REVIEW: "Review fee",
  COMMISSION: "Commission",
  EXPENSE: "Expense claim",
  ADJUSTMENT: "Adjustment",
} as const;
export type EarningKind = keyof typeof EARNING_KINDS;

export const EARNING_STATUSES = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  PAID: "Paid",
  VOID: "Void",
} as const;
export type EarningStatus = keyof typeof EARNING_STATUSES;

/** Team roles paid for audit days. Observers are there to learn, not to be paid. */
export const PAID_TEAM_ROLES = ["TEAM_LEADER", "AUDITOR", "TECHNICAL_EXPERT"];
/** Reviews paid a fee. The application review is office work, part of the salary. */
export const PAID_REVIEW_TYPES = ["TECHNICAL", "DECISION"];

export type Rates = { auditDayRate: number; reviewFee: number; commissionPercent: number };

export type CompletedVisit = {
  id: string;
  cycleId: string;
  label: string;
  completedAt: Date;
  /** Logged audit days, or planned mandays where none were logged. Team total. */
  days: number;
  team: { userId: string; role: string }[];
};

export type CompletedReview = { id: string; cycleId: string; label: string; type: string; reviewerId: string; completedAt: Date };

export type Receipt = {
  id: string;
  cycleId: string;
  label: string;
  /** In the invoice's currency. */
  amount: number;
  currency: string;
  method: string;
  receivedAt: Date;
  /** The cycle's owner, who sold it. */
  ownerId: string | null;
};

export type Accrual = {
  userId: string;
  kind: EarningKind;
  sourceKey: string;
  cycleId: string | null;
  description: string;
  qty: number;
  rate: number;
  currency: string;
  earnedAt: Date;
};

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;

export const amountOf = (l: { qty: number; rate: number }) => round(l.qty * l.rate);

/**
 * The lines this completed work earns that are not in the ledger yet. A person
 * with no rate set earns no line: setting their rate later picks the work up.
 */
export function accruals(input: {
  visits: CompletedVisit[];
  reviews: CompletedReview[];
  receipts: Receipt[];
  rates: Map<string, Rates>;
  baseCurrency: string;
  taken: Set<string>;
}): Accrual[] {
  const out: Accrual[] = [];
  const add = (a: Accrual) => {
    if (input.taken.has(a.sourceKey) || a.rate === 0 || a.qty === 0) return;
    input.taken.add(a.sourceKey);
    out.push(a);
  };

  for (const v of input.visits) {
    const paid = v.team.filter((m) => PAID_TEAM_ROLES.includes(m.role));
    if (!paid.length) continue;
    // ponytail: the team's days are split evenly; edit the line before approving when one auditor did more.
    const share = round(v.days / paid.length);
    for (const m of paid)
      add({
        userId: m.userId,
        kind: "AUDIT",
        sourceKey: `audit:${v.id}:${m.userId}`,
        cycleId: v.cycleId,
        description: `${v.label} (${share} of ${v.days} team days)`,
        qty: share,
        rate: input.rates.get(m.userId)?.auditDayRate ?? 0,
        currency: input.baseCurrency,
        earnedAt: v.completedAt,
      });
  }

  for (const r of input.reviews) {
    if (!PAID_REVIEW_TYPES.includes(r.type)) continue;
    add({
      userId: r.reviewerId,
      kind: "REVIEW",
      sourceKey: `review:${r.id}`,
      cycleId: r.cycleId,
      description: r.label,
      qty: 1,
      rate: input.rates.get(r.reviewerId)?.reviewFee ?? 0,
      currency: input.baseCurrency,
      earnedAt: r.completedAt,
    });
  }

  for (const p of input.receipts) {
    // A credit note offset is not money in; commission is on cash received.
    if (!p.ownerId || p.method === "OFFSET" || p.amount <= 0) continue;
    const pct = input.rates.get(p.ownerId)?.commissionPercent ?? 0;
    add({
      userId: p.ownerId,
      kind: "COMMISSION",
      sourceKey: `commission:${p.id}`,
      cycleId: p.cycleId,
      description: `${pct}% of ${p.currency} ${p.amount.toFixed(2)} received · ${p.label}`,
      qty: p.amount,
      rate: pct / 100,
      currency: p.currency,
      earnedAt: p.receivedAt,
    });
  }

  return out;
}

/** Sums per currency, so a statement never adds taka to dollars. */
export function totalsByCurrency(lines: { qty: number; rate: number; currency: string }[]) {
  const t = new Map<string, number>();
  for (const l of lines) t.set(l.currency, round((t.get(l.currency) ?? 0) + amountOf(l)));
  return [...t.entries()].map(([currency, amount]) => ({ currency, amount }));
}

/** Which status moves are allowed. Paid is final: correct it with an adjustment. */
export const NEXT_STATUS: Record<EarningStatus, EarningStatus[]> = {
  PENDING: ["APPROVED", "VOID"],
  APPROVED: ["PAID", "PENDING", "VOID"],
  PAID: [],
  VOID: [],
};
