import type { Role, State } from "./domain.ts";

/** The one template key the workflow itself knows about. */
export const APPLICATION_KEY = "application";

/**
 * Structural view of a cycle. Any Prisma query that includes these relations
 * satisfies it, so guards never need the generated types.
 */
export type WorkflowCycle = {
  state: string;
  forms: { templateKey: string; submittedAt: Date | null }[];
  aprs: { status: string }[];
  proposals: { status: string }[];
  auditEvents: {
    id: string;
    type: string;
    status: string;
    team: { userId: string; role: string }[];
    findings: { type: string; status: string }[];
  }[];
  reviews: { type: string; outcome: string; reviewerId: string; auditEventId: string | null }[];
  risks: { status: string }[];
  certificate: { status: string } | null;
};

export type Actor = { id: string; roles: Role[] };

export type Ctx = { cycle: WorkflowCycle; actor: Actor };

/** A guard returns null to allow, or the reason it is refusing. */
type Guard = (c: Ctx) => string | null;

export type Transition = {
  to: State;
  action: string;
  roles: Role[];
  guard?: Guard;
  destructive?: boolean;
};

const auditOf = (c: Ctx, type: string) => c.cycle.auditEvents.find((a) => a.type === type);

const openMajors = (c: Ctx) =>
  c.cycle.auditEvents
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

const reviewDone = (c: Ctx, type: string) =>
  c.cycle.reviews.some((r) => r.type === type && r.outcome === "APPROVED");

/**
 * ISO 17021-1 §5.2 / §9.5. The people who audited may not review their own work,
 * and the person deciding may not have done either. Enforced at the transition,
 * not left to a checkbox on a form.
 */
export function impartialityBlock(c: Ctx, forRole: "TECHNICAL" | "DECISION"): string | null {
  const audited = new Set(c.cycle.auditEvents.flatMap((a) => a.team.map((t) => t.userId)));
  if (audited.has(c.actor.id)) {
    return `${forRole === "TECHNICAL" ? "Technical review" : "The certification decision"} cannot be carried out by a member of the audit team (ISO 17021-1 §9.5).`;
  }
  if (forRole === "DECISION") {
    const techReviewers = c.cycle.reviews
      .filter((r) => r.type === "TECHNICAL")
      .map((r) => r.reviewerId);
    if (techReviewers.includes(c.actor.id)) {
      return "The certification decision must be taken by someone other than the technical reviewer (ISO 17021-1 §9.5).";
    }
  }
  return null;
}

const noOpenMajors: Guard = (c) => {
  const n = openMajors(c);
  return n === 0 ? null : `${n} major non-conformity(ies) still open. Close them before proceeding.`;
};

const impartialityDocumented: Guard = (c) =>
  c.cycle.risks.length > 0
    ? null
    : "Record the impartiality risk assessment for this client before contracting (ISO 17021-1 §5.2).";

export const TRANSITIONS: Record<State, Transition[]> = {
  LEAD: [
    { to: "APPLICATION", action: "Convert to application", roles: ["SALES", "ADMIN"] },
    { to: "REFUSED", action: "Mark lost", roles: ["SALES", "ADMIN"], destructive: true },
  ],

  APPLICATION: [
    {
      to: "APPLICATION_REVIEW",
      action: "Submit application",
      // Submitting is the client's own act in the portal; staff keep it for
      // applications taken by phone or email on the client's behalf.
      roles: ["CLIENT", "SALES", "ADMIN"],
      guard: (c) =>
        c.cycle.forms.some((f) => f.templateKey === APPLICATION_KEY)
          ? null
          : "No application form has been started for this cycle.",
    },
  ],

  APPLICATION_REVIEW: [
    {
      to: "APR",
      action: "Accept application",
      roles: ["APP_REVIEWER", "SCHEME_MANAGER"],
      guard: (c) =>
        reviewDone(c, "APPLICATION")
          ? null
          : "Complete the application review before building the audit programme.",
    },
    { to: "APPLICATION", action: "Return for more information", roles: ["APP_REVIEWER", "SCHEME_MANAGER"] },
    { to: "REFUSED", action: "Decline application", roles: ["SCHEME_MANAGER"], destructive: true },
  ],

  APR: [
    {
      to: "PROPOSAL",
      action: "Issue proposal",
      roles: ["SCHEME_MANAGER", "SALES"],
      guard: (c) =>
        c.cycle.aprs.some((a) => a.status === "APPROVED")
          ? null
          : "The audit programme must be approved by the scheme manager first.",
    },
  ],

  PROPOSAL: [
    {
      to: "CONTRACTED",
      action: "Record acceptance",
      roles: ["SALES", "ADMIN"],
      guard: (c) => {
        const sent = c.cycle.proposals.some((p) => p.status === "SENT" || p.status === "ACCEPTED");
        if (!sent) return "No proposal has been sent to the client.";
        return impartialityDocumented(c);
      },
    },
    { to: "REFUSED", action: "Proposal declined", roles: ["SALES"], destructive: true },
  ],

  CONTRACTED: [
    {
      to: "STAGE1",
      action: "Start Stage 1",
      roles: ["SCHEME_MANAGER", "ADMIN"],
      guard: (c) => (auditOf(c, "STAGE1") ? null : "Plan the Stage 1 audit first."),
    },
  ],

  STAGE1: [
    {
      to: "STAGE2",
      action: "Stage 1 complete, proceed to Stage 2",
      roles: ["AUDITOR", "SCHEME_MANAGER"],
      guard: (c) => {
        const s1 = auditOf(c, "STAGE1");
        if (!s1 || s1.status !== "COMPLETE") return "Stage 1 has not been reported as complete.";
        const blockers = s1.findings.filter((f) => f.type === "MAJOR" && f.status !== "CLOSED");
        return blockers.length
          ? `${blockers.length} Stage 1 major finding(s) must be closed before Stage 2.`
          : null;
      },
    },
  ],

  STAGE2: [
    {
      to: "TECHNICAL_REVIEW",
      action: "Submit for technical review",
      roles: ["AUDITOR", "SCHEME_MANAGER"],
      guard: (c) => {
        const s2 = auditOf(c, "STAGE2");
        return s2 && s2.status === "COMPLETE" ? null : "Stage 2 has not been reported as complete.";
      },
    },
  ],

  TECHNICAL_REVIEW: [
    {
      to: "DECISION",
      action: "Technical review passed",
      roles: ["TECHNICAL_REVIEWER"],
      guard: (c) => impartialityBlock(c, "TECHNICAL") ?? noOpenMajors(c),
    },
    { to: "STAGE2", action: "Return to audit team", roles: ["TECHNICAL_REVIEWER"] },
  ],

  DECISION: [
    {
      to: "CERTIFIED",
      action: "Grant certification",
      roles: ["DECISION_MAKER"],
      guard: (c) =>
        impartialityBlock(c, "DECISION") ??
        noOpenMajors(c) ??
        (reviewDone(c, "TECHNICAL") ? null : "Technical review is not recorded as approved."),
    },
    { to: "REFUSED", action: "Refuse certification", roles: ["DECISION_MAKER"], destructive: true },
  ],

  CERTIFIED: [
    { to: "SURVEILLANCE", action: "Open surveillance audit", roles: ["SCHEME_MANAGER", "ADMIN"] },
    { to: "RECERTIFICATION", action: "Open recertification", roles: ["SCHEME_MANAGER", "ADMIN"] },
    { to: "SUSPENDED", action: "Suspend certificate", roles: ["DECISION_MAKER"], destructive: true },
    { to: "WITHDRAWN", action: "Withdraw certificate", roles: ["DECISION_MAKER"], destructive: true },
  ],

  SURVEILLANCE: [
    {
      to: "CERTIFIED",
      action: "Close surveillance",
      roles: ["DECISION_MAKER", "SCHEME_MANAGER"],
      guard: noOpenMajors,
    },
    { to: "SUSPENDED", action: "Suspend certificate", roles: ["DECISION_MAKER"], destructive: true },
  ],

  RECERTIFICATION: [
    {
      to: "CERTIFIED",
      action: "Grant recertification",
      roles: ["DECISION_MAKER"],
      guard: (c) => impartialityBlock(c, "DECISION") ?? noOpenMajors(c),
    },
    { to: "WITHDRAWN", action: "Do not recertify", roles: ["DECISION_MAKER"], destructive: true },
  ],

  SUSPENDED: [
    { to: "CERTIFIED", action: "Lift suspension", roles: ["DECISION_MAKER"], guard: noOpenMajors },
    { to: "WITHDRAWN", action: "Withdraw certificate", roles: ["DECISION_MAKER"], destructive: true },
  ],

  WITHDRAWN: [],
  REFUSED: [],
};

export type Offer = { transition: Transition; blockedBy: string | null };

/** Everything the actor could see on this cycle, each with its blocking reason. */
export function offers(ctx: Ctx): Offer[] {
  const list = TRANSITIONS[ctx.cycle.state as State] ?? [];
  return list.map((transition) => ({
    transition,
    blockedBy: !transition.roles.some((r) => ctx.actor.roles.includes(r))
      ? `Requires the ${transition.roles.join(" or ")} role.`
      : (transition.guard?.(ctx) ?? null),
  }));
}

/** Null if the move is allowed, otherwise the reason it is refused. */
export function check(ctx: Ctx, to: State): string | null {
  const offer = offers(ctx).find((o) => o.transition.to === to);
  if (!offer) return `${ctx.cycle.state} has no transition to ${to}.`;
  return offer.blockedBy;
}
