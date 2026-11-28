export const ROLES = {
  SALES: "Business Development",
  APP_REVIEWER: "Application Reviewer",
  SCHEME_MANAGER: "Scheme Manager",
  AUDITOR: "Auditor / Team Leader",
  TECHNICAL_REVIEWER: "Technical Reviewer",
  DECISION_MAKER: "Certification Decision Maker",
  ADMIN: "Certification Administrator",
  CLIENT: "Client",
} as const;

export type Role = keyof typeof ROLES;

export const STATES = {
  LEAD: "Lead",
  APPLICATION: "Application in progress",
  APPLICATION_REVIEW: "Application under review",
  APR: "Audit programme (APR)",
  PROPOSAL: "Proposal issued",
  CONTRACTED: "Contracted",
  STAGE1: "Stage 1 audit",
  STAGE2: "Stage 2 audit",
  TECHNICAL_REVIEW: "Technical review",
  DECISION: "Certification decision",
  CERTIFIED: "Certified",
  SURVEILLANCE: "Surveillance",
  RECERTIFICATION: "Recertification",
  SUSPENDED: "Suspended",
  WITHDRAWN: "Withdrawn",
  REFUSED: "Refused",
} as const;

export type State = keyof typeof STATES;

/** The happy path, in order. Drives the progress bar. */
export const MAIN_PATH: State[] = [
  "LEAD",
  "APPLICATION",
  "APPLICATION_REVIEW",
  "APR",
  "PROPOSAL",
  "CONTRACTED",
  "STAGE1",
  "STAGE2",
  "TECHNICAL_REVIEW",
  "DECISION",
  "CERTIFIED",
];

export const AUDIT_TYPES = {
  STAGE1: "Stage 1",
  STAGE2: "Stage 2",
  SURVEILLANCE: "Surveillance",
  RECERTIFICATION: "Recertification",
  SPECIAL: "Special / short notice",
} as const;

/** An audit visit's status. Shown to clients, so never the raw enum. */
export const AUDIT_STATUSES = {
  PLANNED: "Planned",
  COMPLETE: "Complete",
} as const;

/** Where a visit's audit plan stands with the client (ISO 17021-1 §9.2.3). */
export const PLAN_STATUSES = {
  NOT_NEEDED: "No formal plan for Stage 1",
  NOT_SENT: "Plan not sent",
  AWAITING_CLIENT: "Awaiting client agreement",
  OBJECTED: "Client objected",
  AGREED: "Plan agreed",
} as const;

export const CERTIFICATE_STATUSES = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
} as const;

export const TEAM_ROLES = {
  TEAM_LEADER: "Team leader",
  AUDITOR: "Auditor",
  TECHNICAL_EXPERT: "Technical expert",
  OBSERVER: "Observer",
} as const;

export const FINDING_TYPES = {
  MAJOR: "Major non-conformity",
  MINOR: "Minor non-conformity",
  OFI: "Opportunity for improvement",
} as const;

export const FINDING_STATES = {
  OPEN: "Open",
  RESPONDED: "Response submitted",
  VERIFIED: "Evidence verified",
  CLOSED: "Closed",
} as const;

export const REVIEW_OUTCOMES = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REFUSED: "Refused",
} as const;

export const RISK_STATUSES = {
  OPEN: "Open",
  TREATED: "Treated",
  ACCEPTED: "Accepted",
} as const;

export const APR_STATUSES = {
  DRAFT: "Draft",
  APPROVED: "Approved",
} as const;

export const PROPOSAL_STATUSES = {
  DRAFT: "Draft",
  SENT: "Sent",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  SUPERSEDED: "Superseded",
} as const;

export const EMAIL_STATUSES = {
  PENDING: "Queued",
  SENT: "Sent",
  FAILED: "Failed",
} as const;

export const TEMPLATE_CATEGORIES = {
  SALES: "Sales",
  AUDIT: "Audit",
  REVIEW: "Review",
  GENERAL: "General",
} as const;

export const DUE_STATUSES = {
  OVERDUE: "Overdue",
  DUE_SOON: "Due soon",
  SCHEDULED: "Scheduled",
} as const;

export const REVIEW_TYPES = {
  APPLICATION: "Application review",
  PRIMARY: "Primary review",
  TECHNICAL: "Technical review",
  DECISION: "Certification decision",
} as const;

export const RISK_CATEGORIES = {
  IMPARTIALITY: "Impartiality",
  TECHNICAL: "Technical competence",
  COMMERCIAL: "Commercial",
  SCHEDULE: "Schedule",
} as const;

export const SCHEME_NAMES: Record<string, string> = {
  ISO9001: "ISO 9001",
  ISO14001: "ISO 14001",
  ISO45001: "ISO 45001",
  ISO22000: "ISO 22000",
  ISO27001: "ISO/IEC 27001",
  ISO20000: "ISO/IEC 20000-1",
};

export const parseRoles = (s: string): Role[] =>
  s.split(",").map((r) => r.trim()).filter((r): r is Role => r in ROLES);

export const INVOICE_STATUSES = {
  DRAFT: "Draft",
  ISSUED: "Issued",
  OVERDUE: "Overdue",
  PART_PAID: "Part paid",
  PAID: "Paid",
  VOID: "Void",
} as const;

export const INVOICE_KINDS = {
  INVOICE: "Invoice",
  CREDIT_NOTE: "Credit note",
} as const;

export const PAYMENT_METHODS = {
  BANK_TRANSFER: "Bank transfer",
  CARD: "Card",
  CHEQUE: "Cheque",
  CASH: "Cash",
  OFFSET: "Credit note offset",
} as const;

export const EMAIL_KINDS = {
  INVOICE: "Invoice",
  CREDIT_NOTE: "Credit note",
  REMINDER: "Payment reminder",
  RECEIPT: "Payment receipt",
  APPOINTMENT: "Appointment confirmation",
  AUDIT_PLAN: "Audit plan",
  CASE: "Appeal or complaint",
  AUDIT_REMINDER: "Audit notice",
  CERTIFICATE_EXPIRED: "Certificate expiry",
  HANDOFF: "Staff notification",
} as const;

/**
 * A diary entry, not an accredited activity. An audit visit is still an
 * AuditEvent with mandays and a team; OPENING and CLOSING are the meetings that
 * bracket one, which the client attends and therefore has to be able to see.
 */
export const APPOINTMENT_KINDS = {
  CALL: "Introductory call",
  MEETING: "Meeting",
  SITE_VISIT: "Site visit",
  OPENING: "Opening meeting",
  CLOSING: "Closing meeting",
  REVIEW: "Review meeting",
} as const;

export const APPOINTMENT_STATUSES = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
} as const;
