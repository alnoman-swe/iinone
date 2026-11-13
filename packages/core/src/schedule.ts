/**
 * Every date in a certification cycle is derived from the decision date. Nothing
 * here is stored, so a corrected decision date silently corrects the whole
 * programme — which is the thing spreadsheets get wrong and then miss a window.
 */

export type DueStatus = "OVERDUE" | "DUE_SOON" | "SCHEDULED";

export type DueItem = {
  type: "SURVEILLANCE" | "RECERTIFICATION" | "EXPIRY";
  label: string;
  /** The date by which the activity must be complete. */
  dueDate: Date;
  status: DueStatus;
  daysRemaining: number;
  rule: string;
};

const DAY = 86_400_000;
const DUE_SOON_DAYS = 60;
/** Recertification must be finished before expiry, not started. */
const RECERT_BUFFER_MONTHS = 3;

export function addMonths(d: Date, n: number): Date {
  // UTC throughout: a calendar date is stored as UTC midnight, so the server's zone must not move it.
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  r.setUTCDate(Math.min(day, new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate()));
  return r;
}

export const expiryOf = (decisionDate: Date) => addMonths(decisionDate, 36);

const statusFor = (dueDate: Date, now: Date): DueStatus => {
  const days = Math.ceil((dueDate.getTime() - now.getTime()) / DAY);
  return days < 0 ? "OVERDUE" : days <= DUE_SOON_DAYS ? "DUE_SOON" : "SCHEDULED";
};

/**
 * The full surveillance programme for a certified cycle.
 * `anchor` is the Stage 2 audit end date if known, otherwise the decision date —
 * IAF requires the first surveillance within 12 months of the Stage 2 audit.
 */
export function programme(
  decisionDate: Date,
  opts: { anchor?: Date; completed?: Date[]; now: Date; expiry?: Date },
): DueItem[] {
  const now = opts.now;
  const anchor = opts.anchor ?? decisionDate;
  const expiry = opts.expiry ?? expiryOf(decisionDate);

  const items: DueItem[] = [
    {
      type: "SURVEILLANCE",
      label: "Surveillance audit 1",
      dueDate: addMonths(anchor, 12),
      rule: "ISO 17021-1 §9.6.2 — within 12 months of the Stage 2 audit",
      status: "SCHEDULED",
      daysRemaining: 0,
    },
    {
      type: "SURVEILLANCE",
      label: "Surveillance audit 2",
      dueDate: addMonths(anchor, 24),
      rule: "ISO 17021-1 §9.6.2 — at least annually thereafter",
      status: "SCHEDULED",
      daysRemaining: 0,
    },
    {
      type: "RECERTIFICATION",
      label: "Recertification audit complete",
      dueDate: addMonths(expiry, -RECERT_BUFFER_MONTHS),
      rule: "ISO 17021-1 §9.6.3 — completed before expiry",
      status: "SCHEDULED",
      daysRemaining: 0,
    },
    {
      type: "EXPIRY",
      label: "Certificate expires",
      dueDate: expiry,
      rule: "Three-year certification cycle",
      status: "SCHEDULED",
      daysRemaining: 0,
    },
  ];

  const done = opts.completed?.length ?? 0;
  return items
    .filter((item, i) => !(item.type === "SURVEILLANCE" && i < done))
    .map((item) => ({
      ...item,
      status: statusFor(item.dueDate, now),
      daysRemaining: Math.ceil((item.dueDate.getTime() - now.getTime()) / DAY),
    }));
}

/** A cycle as the programme reads it. Structurally a Prisma cycle with its visits. */
export type CycleDates = {
  decisionDate: Date | null;
  expiryDate?: Date | null;
  auditEvents: { type: string; actualEnd: Date | null }[];
};

/**
 * The current three-year period. It opens with the audit the latest decision
 * rests on — Stage 2, or the recertification audit once recertified — and only
 * surveillance done since then counts against it. Without this, a recertified
 * client keeps the first period's anchor and surveillances, and its new
 * programme shows no surveillance at all.
 */
export function period(c: CycleDates & { decisionDate: Date }) {
  const decided = c.decisionDate;
  const opening = c.auditEvents
    .filter((a) => (a.type === "STAGE2" || a.type === "RECERTIFICATION") && a.actualEnd && a.actualEnd <= decided)
    .map((a) => a.actualEnd!)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const anchor = opening ?? decided;
  const completed = c.auditEvents
    .filter((a) => a.type === "SURVEILLANCE" && a.actualEnd && a.actualEnd > anchor)
    .map((a) => a.actualEnd!);
  return { anchor, completed, expiry: c.expiryDate ?? undefined };
}

/** The programme of a cycle's current period; empty until certified. */
/** `now` is the office's calendar date (`todayIn(bodyZone)`), so "overdue" turns at the office's midnight. */
export const programmeOf = (c: CycleDates, now: Date): DueItem[] =>
  c.decisionDate ? programme(c.decisionDate, { ...period({ ...c, decisionDate: c.decisionDate }), now }) : [];

/** The item that needs attention first: anything overdue or due soon, else the next one. */
export function nextDue(c: CycleDates, now: Date): DueItem | null {
  const list = programmeOf(c, now);
  return list.find((i) => i.status !== "SCHEDULED") ?? list[0] ?? null;
}

/**
 * The expiry of a recertified certificate. It always runs on from the old
 * expiry: granted early, the client loses nothing (ISO 17021-1 §9.6.3.2.3);
 * restored after a lapse, the lapse is not rewarded with extra time
 * (§9.6.3.2.5, "based on prior certification cycle"). Only a certificate with
 * no expiry on record starts its three years from the decision.
 */
export const renewedExpiry = (oldExpiry: Date | null, decided: Date) =>
  oldExpiry ? addMonths(oldExpiry, 36) : expiryOf(decided);
