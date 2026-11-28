import type { Role } from "./domain.ts";

/**
 * Appeals and complaints (ISO 17021-1 §9.7, §9.8). One record, one lifecycle:
 *
 *   RECEIVED ──validate──▶ INVESTIGATING ──decide──▶ DECIDED ──close──▶ CLOSED
 *      └──────── not valid (with reasons) ─────────▶ DECIDED
 *
 * An appeal asks the body to reconsider a decision it took about the client.
 * A complaint is dissatisfaction from anyone — about the body's own work, or
 * about a client it certifies. The rules below are what make the process
 * credible: independence of whoever handles and decides, a formal end, and a
 * referral to the certified client when they are the subject.
 */

export const CASE_KINDS = {
  APPEAL: "Appeal",
  COMPLAINT: "Complaint",
} as const;
export type CaseKind = keyof typeof CASE_KINDS;

export const CASE_STATES = {
  RECEIVED: "Received",
  INVESTIGATING: "Under investigation",
  DECIDED: "Decided",
  CLOSED: "Closed",
} as const;
export type CaseState = keyof typeof CASE_STATES;

export const CASE_OUTCOMES = {
  UPHELD: "Upheld",
  PARTLY_UPHELD: "Partly upheld",
  NOT_UPHELD: "Not upheld",
  NOT_VALID: "Not valid",
} as const;
export type CaseOutcome = keyof typeof CASE_OUTCOMES;

export const CASE_CHANNELS = {
  STAFF: "Recorded by staff",
  PORTAL: "Client portal",
  PUBLIC: "Public form",
} as const;

/** §9.8.11: whether the subject and its resolution may be made public. */
export const DISCLOSURE = {
  AGREED: "Agreed to publish",
  NOT_AGREED: "Not to be published",
} as const;

/** Who registers, validates and assigns cases. */
export const CASE_MANAGERS: Role[] = ["SCHEME_MANAGER", "ADMIN"];
/** Who may take the decision, subject to independence. */
export const CASE_DECIDERS: Role[] = ["SCHEME_MANAGER", "DECISION_MAKER", "ADMIN"];

/** A reference that reads on a letter: APL-2026-003, CMP-2026-014. */
export const caseReference = (kind: string, year: number, seq: number) =>
  `${kind === "APPEAL" ? "APL" : "CMP"}-${year}-${String(seq).padStart(3, "0")}`;

/** The certification work a case is about, as far as independence needs it. */
export type CaseSubject = {
  kind: string;
  /** A staff member the complaint names, if any. */
  subjectUserId?: string | null;
  cycle?: {
    auditEvents: { team: { userId: string }[] }[];
    reviews: { type: string; reviewerId: string }[];
    /** State changes, so a suspension or withdrawal counts as a decision taken. */
    auditLogs?: { actorId: string | null }[];
  } | null;
};

/**
 * Everyone involved in the subject: who audited the certification, who
 * reviewed it or took its decisions, and anyone the complaint names.
 * §9.7.2 and §9.7.7 for appeals; §9.8.9 for complaints.
 */
export function involvedIn(subject: CaseSubject): Set<string> {
  const ids = new Set<string>();
  for (const a of subject.cycle?.auditEvents ?? []) for (const t of a.team) ids.add(t.userId);
  for (const r of subject.cycle?.reviews ?? [])
    if (r.type === "TECHNICAL" || r.type === "DECISION") ids.add(r.reviewerId);
  for (const l of subject.cycle?.auditLogs ?? []) if (l.actorId) ids.add(l.actorId);
  if (subject.subjectUserId) ids.add(subject.subjectUserId);
  return ids;
}

/** Null when `userId` may handle or decide this case, otherwise why not. */
export function independenceBlock(subject: CaseSubject, userId: string, as: "handle" | "decide"): string | null {
  if (!involvedIn(subject).has(userId)) return null;
  const what = subject.kind === "APPEAL" ? "appeal" : "complaint";
  return as === "handle"
    ? `This person audited, reviewed or decided the certification this ${what} is about, or is named in it, so they cannot handle it (ISO 17021-1 ${subject.kind === "APPEAL" ? "§9.7.2" : "§9.8.9"}).`
    : `This ${what} must be decided by someone not previously involved in its subject (ISO 17021-1 ${subject.kind === "APPEAL" ? "§9.7.7" : "§9.8.9"}).`;
}

/** The fields closing reads. */
export type ClosingCase = {
  kind: string;
  status: string;
  outcome: string;
  correctiveAction: string;
  aboutClient: boolean;
  referredToClientAt: Date | null;
  publicDisclosure: string;
};

const upheld = (outcome: string) => outcome === "UPHELD" || outcome === "PARTLY_UPHELD";

/**
 * Null when the case can be formally closed. Closing sends the formal notice
 * of the end of the process (§9.7.8, §9.8.10), so everything that notice
 * stands on must already be on the record.
 */
export function closeBlock(c: ClosingCase): string | null {
  if (c.status !== "DECIDED") return "Record the decision before closing.";
  if (upheld(c.outcome) && !c.correctiveAction.trim())
    return "An upheld case needs the correction and corrective action taken (ISO 17021-1 §9.7.4 c, §9.8.6 c).";
  if (c.kind === "COMPLAINT" && c.aboutClient && c.outcome !== "NOT_VALID" && !c.referredToClientAt)
    return "Refer this complaint to the certified client before closing it (ISO 17021-1 §9.8.4).";
  if (c.kind === "COMPLAINT" && c.outcome !== "NOT_VALID" && !c.publicDisclosure)
    return "Record whether the complaint and its resolution may be made public (ISO 17021-1 §9.8.11).";
  return null;
}

/** What may happen next, so the screen offers exactly the legal moves. */
export function nextSteps(c: { status: string; kind: string; aboutClient: boolean; referredToClientAt: Date | null; outcome: string }) {
  return {
    validate: c.status === "RECEIVED",
    update: c.status === "RECEIVED" || c.status === "INVESTIGATING",
    decide: c.status === "INVESTIGATING",
    refer: c.kind === "COMPLAINT" && c.aboutClient && !c.referredToClientAt && (c.status === "INVESTIGATING" || (c.status === "DECIDED" && c.outcome !== "NOT_VALID")),
    close: c.status === "DECIDED",
  };
}
