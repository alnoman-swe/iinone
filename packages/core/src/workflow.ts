import { ROLES, STATES, type Role, type State } from "./domain.ts";
import { addMonths } from "./schedule.ts";

/** The two template keys the workflow itself knows about. */
export const APPLICATION_KEY = "application";
export const AUDIT_REPORT_KEY = "audit-report";
/** The per-visit plan agreed with the client before the audit (ISO 17021-1 §9.2.3). */
export const AUDIT_PLAN_KEY = "audit-plan";

/**
 * Structural view of a cycle. Any Prisma query that includes these relations
 * satisfies it, so guards never need the generated types.
 */
export type WorkflowCycle = {
  state: string;
  /** `scope` is "" for a cycle document, or the audit visit id it reports on. */
  forms: { templateKey: string; scope: string; submittedAt: Date | null }[];
  aprs: { status: string }[];
  proposals: { status: string }[];
  auditEvents: {
    id: string;
    type: string;
    status: string;
    actualEnd?: Date | null;
    team: { userId: string; role: string }[];
    findings: { type: string; status: string; closedAt?: Date | null }[];
  }[];
  reviews: { type: string; outcome: string; reviewerId: string; auditEventId: string | null; createdAt?: Date }[];
  risks: { status: string }[];
  certificate: { status: string; expiryDate?: Date | null } | null;
  /** Appeals and complaints on this cycle. Optional so pure callers can leave it out. */
  cases?: { kind: string; status: string }[];
};

export type Actor = { id: string; roles: Role[] };

export type Ctx = { cycle: WorkflowCycle; actor: Actor };

/**
 * A refusal, and the tab on the cycle record where it is put right. Guards may
 * return a plain string, in which case the transition's own `where` applies.
 */
export type Blocked = { reason: string; where: string };

/** A guard returns null to allow, or the reason it is refusing. */
type Guard = (c: Ctx) => string | Blocked | null;

export type Transition = {
  to: State;
  action: string;
  roles: Role[];
  guard?: Guard;
  destructive?: boolean;
  /** Tab suffix on the cycle record where this gate is cleared: "" is the overview. */
  where?: string;
};

const TAB = { overview: "", documents: "/documents", apr: "/apr", proposal: "/proposal", audits: "/audits" };

const auditsOf = (c: Ctx, type: string) => c.cycle.auditEvents.filter((a) => a.type === type);

const openMajors = (c: Ctx) =>
  c.cycle.auditEvents
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

/**
 * The latest review of a type is the one that stands: a technical reviewer who
 * approved, then found a problem and recorded a refusal, has not approved.
 * With `since`, the review must also postdate it — a recertification decision
 * cannot be the one taken three years ago.
 */
const reviewDone = (c: Ctx, type: string, since?: Date | null) => {
  const latest = c.cycle.reviews
    .filter((r) => r.type === type)
    .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0))
    .at(-1);
  if (latest?.outcome !== "APPROVED") return false;
  return !since || !latest.createdAt || latest.createdAt >= since;
};

const reportSubmitted = (c: Ctx, auditEventId: string) =>
  c.cycle.forms.some(
    (f) => f.templateKey === AUDIT_REPORT_KEY && f.scope === auditEventId && f.submittedAt !== null,
  );

const LABEL: Record<string, string> = {
  STAGE1: "Stage 1",
  STAGE2: "Stage 2",
  SURVEILLANCE: "surveillance",
  RECERTIFICATION: "recertification",
};

/**
 * ISO 17021-1 §9.4.8: every audit ends in a report. A visit counts as done
 * only when it is reported complete *and* its report has been submitted — the
 * report is what the technical reviewer and the decision maker actually read.
 */
const reported = (c: Ctx, type: string): string | Blocked | null => {
  const visits = auditsOf(c, type);
  const label = LABEL[type] ?? type;
  if (visits.length === 0) return `Plan the ${label} audit first.`;
  const unfinished = visits.find((a) => a.status !== "COMPLETE");
  if (unfinished) return `The ${label} audit has not been reported as complete.`;
  const unreported = visits.find((a) => !reportSubmitted(c, a.id));
  if (unreported) return `Submit the ${label} audit report before proceeding.`;
  return null;
};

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
  return n === 0
    ? null
    : { reason: `${n} major non-conformity(ies) still open. Close them before proceeding.`, where: TAB.audits };
};

const impartialityDocumented: Guard = (c) =>
  c.cycle.risks.length > 0
    ? null
    : {
        reason: "Record the impartiality risk assessment for this client before contracting (ISO 17021-1 §5.2).",
        where: TAB.overview,
      };

/** The review the workflow blocks on, recorded on the overview. */
const reviewRecorded =
  (type: string, label: string, since?: (c: Ctx) => Date | null | undefined): Guard =>
  (c) =>
    reviewDone(c, type, since?.(c))
      ? null
      : { reason: `Record the ${label} with an approved outcome first.`, where: TAB.overview };

/** When the latest visit of a type was completed: what a fresh review must follow. */
const lastEnded = (type: string) => (c: Ctx) =>
  auditsOf(c, type)
    .map((a) => a.actualEnd)
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime())
    .at(-1);

/**
 * When the latest report on visits of a type was submitted. A real instant,
 * unlike actualEnd (a calendar day anyone can type): a decision recorded
 * before it was taken without the report (ISO 17021-1 §9.5.1).
 */
const lastReported = (c: Ctx, visits: { id: string; actualEnd?: Date | null }[]) =>
  [
    ...c.cycle.forms.filter((f) => f.templateKey === AUDIT_REPORT_KEY && visits.some((v) => v.id === f.scope)).map((f) => f.submittedAt),
    ...visits.map((v) => v.actualEnd),
  ]
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime())
    .at(-1);

/**
 * ISO 17021-1 §9.5.1.1 covers every decision on a certificate — refusing,
 * suspending, restoring, withdrawing — not only granting it. The same people
 * are kept out of all of them.
 */
const decidedImpartially: Guard = (c) => impartialityBlock(c, "DECISION");

/**
 * ISO 17021-1 §9.5.2 c): a minor may stay open at the decision, but only once
 * the client's plan for correction and corrective action is in and accepted.
 */
const minorsHavePlan: Guard = (c) => {
  // A client's answer is not acceptance: the body verifies the plan (§9.5.2 c).
  const n = c.cycle.auditEvents
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MINOR" && (f.status === "OPEN" || f.status === "RESPONDED")).length;
  return n === 0
    ? null
    : { reason: `${n} minor non-conformity(ies) have no correction plan accepted by us yet. Verify the client's plan first (ISO 17021-1 §9.5.2).`, where: TAB.audits };
};

/**
 * ISO 17021-1 §9.5.3.2: a Stage 2 major not verified within six months of the
 * last Stage 2 day means another Stage 2 before certification is recommended.
 */
export function sixMonthBlock(c: Ctx, now = new Date()): Blocked | null {
  const end = lastEnded("STAGE2")(c);
  if (!end) return null;
  const limit = addMonths(end, 6);
  const late = auditsOf(c, "STAGE2")
    .flatMap((a) => a.findings)
    .some((f) => f.type === "MAJOR" && (f.closedAt ?? now) > limit);
  return late
    ? {
        reason: "A Stage 2 major was not verified within six months of the audit. Plan and complete a new Stage 2 audit before certifying (ISO 17021-1 §9.5.3.2).",
        where: TAB.audits,
      }
    : null;
}

/**
 * ISO 17021-1 §9.6.3.2.5: a lapsed certificate can be restored by completing
 * recertification within six months of expiry; after that the client starts
 * again from at least a Stage 2.
 */
export function restoreWindowBlock(c: Ctx, now = new Date()): string | null {
  const expiry = c.cycle.certificate?.expiryDate;
  if (!expiry || now <= addMonths(expiry, 6)) return null;
  return "The certificate expired more than six months ago and can no longer be restored (ISO 17021-1 §9.6.3.2.5). Withdraw it and start a new application, which begins at Stage 1 and Stage 2.";
}

/** ISO 17021-1 §9.7: no decision is taken over the head of an appeal still being heard. */
const noOpenAppeal: Guard = (c) =>
  (c.cycle.cases ?? []).some((k) => k.kind === "APPEAL" && k.status !== "CLOSED")
    ? { reason: "An appeal on this certification is still open. Decide and close it first (ISO 17021-1 §9.7).", where: TAB.overview }
    : null;

/**
 * ISO 17021-1 §9.6.1: a surveillance may be closed on the team leader's word,
 * unless it raised a major. Then someone who did not audit reviews it and the
 * decision is recorded after the visit.
 */
const surveillanceMajorReviewed: Guard = (c) => {
  const latest = auditsOf(c, "SURVEILLANCE")
    .filter((a) => a.actualEnd)
    .sort((a, b) => a.actualEnd!.getTime() - b.actualEnd!.getTime())
    .at(-1);
  if (!latest?.findings.some((f) => f.type === "MAJOR")) return null;
  return reviewDone(c, "DECISION", lastReported(c, [latest]))
    ? null
    : {
        reason: "This surveillance raised a major non-conformity. A decision maker who was not on the audit team must record a decision before it is closed (ISO 17021-1 §9.6.1).",
        where: TAB.overview,
      };
};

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
      where: TAB.documents,
      // Submitted, not merely started: submission is what freezes the form and
      // carries its scope and standards onto the cycle.
      guard: (c) => {
        const form = c.cycle.forms.find((f) => f.templateKey === APPLICATION_KEY && f.scope === "");
        if (!form) return "No application form has been started for this cycle.";
        return form.submittedAt ? null : "Submit the application form first.";
      },
    },
  ],

  APPLICATION_REVIEW: [
    {
      to: "APR",
      action: "Accept application",
      roles: ["APP_REVIEWER", "SCHEME_MANAGER"],
      where: TAB.overview,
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
      where: TAB.apr,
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
      where: TAB.proposal,
      guard: (c) => {
        // Acceptance is its own act: it is what drafts the invoices and checks the validity date.
        if (!c.cycle.proposals.some((p) => p.status === "ACCEPTED"))
          return c.cycle.proposals.some((p) => p.status === "SENT")
            ? "The client has not accepted the proposal yet. Record their acceptance on the proposal."
            : "No proposal has been sent to the client.";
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
      where: TAB.audits,
      guard: (c) => {
        const s1 = auditsOf(c, "STAGE1")[0];
        if (!s1) return "Plan the Stage 1 audit first.";
        // ISO 17021-1 §9.2.2: an audit team with a named leader before the audit begins.
        return s1.team.some((t) => t.role === "TEAM_LEADER")
          ? null
          : "Appoint a team leader to the Stage 1 audit first.";
      },
    },
  ],

  STAGE1: [
    {
      to: "STAGE2",
      action: "Stage 1 complete, proceed to Stage 2",
      roles: ["AUDITOR", "SCHEME_MANAGER"],
      where: TAB.audits,
      guard: (c) => {
        const done = reported(c, "STAGE1");
        if (done) return done;
        const blockers = auditsOf(c, "STAGE1")
          .flatMap((a) => a.findings)
          .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED");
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
      where: TAB.audits,
      guard: (c) => {
        const done = reported(c, "STAGE2");
        if (done) return done;
        // §9.3.1: Stage 2 follows Stage 1, never the other way round.
        const s1 = lastEnded("STAGE1")(c);
        const s2 = lastEnded("STAGE2")(c);
        return s1 && s2 && s2 < s1 ? "The Stage 2 audit is dated before Stage 1 ended. Correct the audit dates." : null;
      },
    },
  ],

  TECHNICAL_REVIEW: [
    {
      to: "DECISION",
      action: "Technical review passed",
      roles: ["TECHNICAL_REVIEWER"],
      where: TAB.overview,
      guard: (c) =>
        impartialityBlock(c, "TECHNICAL") ??
        noOpenMajors(c) ??
        reviewRecorded("TECHNICAL", "technical review")(c),
    },
    { to: "STAGE2", action: "Return to audit team", roles: ["TECHNICAL_REVIEWER"] },
  ],

  DECISION: [
    {
      to: "CERTIFIED",
      action: "Grant certification",
      roles: ["DECISION_MAKER"],
      where: TAB.overview,
      guard: (c) =>
        impartialityBlock(c, "DECISION") ??
        noOpenAppeal(c) ??
        noOpenMajors(c) ??
        minorsHavePlan(c) ??
        sixMonthBlock(c) ??
        (reviewDone(c, "TECHNICAL") ? null : "Technical review is not recorded as approved.") ??
        // ISO 17021-1 §9.5.2: the decision itself is a documented act.
        reviewRecorded("DECISION", "certification decision")(c),
    },
    { to: "REFUSED", action: "Refuse certification", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
  ],

  CERTIFIED: [
    { to: "SURVEILLANCE", action: "Open surveillance audit", roles: ["SCHEME_MANAGER", "ADMIN"] },
    { to: "RECERTIFICATION", action: "Open recertification", roles: ["SCHEME_MANAGER", "ADMIN"] },
    { to: "SUSPENDED", action: "Suspend certificate", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
    { to: "WITHDRAWN", action: "Withdraw certificate", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
  ],

  SURVEILLANCE: [
    {
      to: "CERTIFIED",
      action: "Close surveillance",
      roles: ["DECISION_MAKER", "SCHEME_MANAGER"],
      where: TAB.audits,
      guard: (c) => reported(c, "SURVEILLANCE") ?? noOpenMajors(c) ?? surveillanceMajorReviewed(c),
    },
    { to: "SUSPENDED", action: "Suspend certificate", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
  ],

  RECERTIFICATION: [
    {
      to: "CERTIFIED",
      action: "Grant recertification",
      roles: ["DECISION_MAKER"],
      where: TAB.audits,
      guard: (c) =>
        impartialityBlock(c, "DECISION") ??
        restoreWindowBlock(c) ??
        noOpenAppeal(c) ??
        reported(c, "RECERTIFICATION") ??
        noOpenMajors(c) ??
        minorsHavePlan(c) ??
        // ISO 17021-1 §9.6.3.2.2: recertification is decided on its own audit's results.
        reviewRecorded("DECISION", "recertification decision", (c) => lastReported(c, auditsOf(c, "RECERTIFICATION")))(c),
    },
    { to: "WITHDRAWN", action: "Do not recertify", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
  ],

  SUSPENDED: [
    {
      to: "CERTIFIED",
      action: "Lift suspension",
      roles: ["DECISION_MAKER"],
      guard: (c) =>
        impartialityBlock(c, "DECISION") ??
        (c.cycle.certificate?.status === "EXPIRED" || (c.cycle.certificate?.expiryDate && c.cycle.certificate.expiryDate <= new Date())
          ? "The certificate expired while suspended. It cannot be reinstated; withdraw it and start a new application."
          : noOpenMajors(c)),
    },
    { to: "WITHDRAWN", action: "Withdraw certificate", roles: ["DECISION_MAKER"], destructive: true, guard: decidedImpartially },
  ],

  WITHDRAWN: [],
  REFUSED: [],
};

/** Who records each review. The transition that reads it is gated separately. */
export const REVIEWERS: Record<string, Role[]> = {
  APPLICATION: ["APP_REVIEWER", "SCHEME_MANAGER"],
  PRIMARY: ["AUDITOR", "SCHEME_MANAGER"],
  TECHNICAL: ["TECHNICAL_REVIEWER"],
  DECISION: ["DECISION_MAKER"],
};

/** The stages at which each review may be recorded. A primary review has none. */
const REVIEW_STAGES: Record<string, State[]> = {
  APPLICATION: ["APPLICATION_REVIEW"],
  TECHNICAL: ["TECHNICAL_REVIEW"],
  // Every decision on a certificate, not only the first (ISO 17021-1 §9.5.1.1).
  DECISION: ["DECISION", "CERTIFIED", "SURVEILLANCE", "RECERTIFICATION", "SUSPENDED"],
};

/**
 * Null if the actor may record this review, otherwise why not. The gate that
 * matters is here, not only on the transition: a team leader who records the
 * technical review has reviewed their own audit, whoever presses the button.
 */
export function reviewBlock(ctx: Ctx, type: string): string | null {
  const roles = REVIEWERS[type];
  if (!roles) return `Unknown review type ${type}.`;
  if (!roles.some((r) => ctx.actor.roles.includes(r))) return `Requires the ${roles.map((r) => ROLES[r]).join(" or ")} role.`;
  // A review is of the file as it stands at its stage. Recorded early, it
  // would approve an audit that had not happened, by someone not yet barred.
  const stages = REVIEW_STAGES[type];
  if (stages && !stages.includes(ctx.cycle.state as State))
    return `This review is recorded at "${STATES[stages[0]]}"; the file is at "${STATES[ctx.cycle.state as State] ?? ctx.cycle.state}".`;
  if (type === "TECHNICAL" || type === "DECISION") return impartialityBlock(ctx, type);
  return null;
}

/**
 * ISO 17021-1 §9.4.9–9.4.10: a non-conformity is closed on the client's
 * correction and corrective action, root cause identified. An OFI asks for none.
 */
export function findingCloseBlock(f: { type: string; correction: string; rootCause: string; correctiveAction: string }): string | null {
  if (f.type === "OFI") return null;
  const missing = [
    !f.correction.trim() && "correction",
    !f.rootCause.trim() && "root cause",
    !f.correctiveAction.trim() && "corrective action",
  ].filter(Boolean);
  return missing.length ? `Record the ${missing.join(", ")} before closing this non-conformity.` : null;
}

export type Offer = {
  transition: Transition;
  blockedBy: string | null;
  /** Tab suffix where the block is cleared; undefined when the block is a missing role. */
  where?: string;
};

/** Everything the actor could see on this cycle, each with its blocking reason. */
export function offers(ctx: Ctx): Offer[] {
  const list = TRANSITIONS[ctx.cycle.state as State] ?? [];
  return list.map((transition) => {
    if (!transition.roles.some((r) => ctx.actor.roles.includes(r))) {
      return { transition, blockedBy: `Requires the ${transition.roles.map((r) => ROLES[r]).join(" or ")} role.` };
    }
    const result = transition.guard?.(ctx) ?? null;
    if (result === null) return { transition, blockedBy: null };
    if (typeof result === "string") return { transition, blockedBy: result, where: transition.where };
    return { transition, blockedBy: result.reason, where: result.where };
  });
}

/** Null if the move is allowed, otherwise the reason it is refused. */
export function check(ctx: Ctx, to: State): string | null {
  const offer = offers(ctx).find((o) => o.transition.to === to);
  if (!offer) return `${ctx.cycle.state} has no transition to ${to}.`;
  return offer.blockedBy;
}

/**
 * When each state was reached, from the append-only log. The latest entry wins:
 * a cycle returned for more information and re-submitted "reached" review the
 * second time, and that is the date a reader wants.
 */
export function reachedAt(
  logs: { toState: string; at: Date }[],
): Partial<Record<State, Date>> {
  const out: Partial<Record<State, Date>> = {};
  for (const l of logs) {
    if (!l.toState) continue;
    const prev = out[l.toState as State];
    if (!prev || l.at > prev) out[l.toState as State] = l.at;
  }
  return out;
}

/**
 * ISO 17021-1 §9.2.3: before each audit there is a plan, communicated to the
 * client, with the dates agreed in advance. Stage 1 is the exception the
 * standard itself makes (§9.3.1.2.1, Note). Null when the visit may be reported.
 */
export function planBlock(visit: { type: string; planSentAt: Date | null; planAgreedAt: Date | null }): string | null {
  if (visit.type === "STAGE1") return null;
  if (!visit.planSentAt) return "Submit the audit plan for this visit and send it to the client first (ISO 17021-1 §9.2.3).";
  if (!visit.planAgreedAt) return "The client has not agreed the audit plan yet. Ask them to agree it in the portal, or record how they agreed it (ISO 17021-1 §9.2.3.4).";
  return null;
}

/** Where a visit's plan stands, in the words both sides read. */
export function planStatus(visit: {
  type: string;
  planSentAt: Date | null;
  planAgreedAt: Date | null;
  planObjectedAt: Date | null;
}): "NOT_NEEDED" | "NOT_SENT" | "AWAITING_CLIENT" | "OBJECTED" | "AGREED" {
  if (visit.planAgreedAt) return "AGREED";
  if (visit.planObjectedAt) return "OBJECTED";
  if (visit.planSentAt) return "AWAITING_CLIENT";
  return visit.type === "STAGE1" ? "NOT_NEEDED" : "NOT_SENT";
}

/** The audit visit a stage cannot be left without. */
const VISIT_FOR: Partial<Record<State, string>> = {
  CONTRACTED: "STAGE1",
  STAGE2: "STAGE2",
  SURVEILLANCE: "SURVEILLANCE",
  RECERTIFICATION: "RECERTIFICATION",
};

/**
 * The visit to plan as a cycle enters `to`, or null when it already has one.
 * Stage 1 and Stage 2 happen once, so any existing visit will do (a return
 * from technical review does not owe a second Stage 2). Surveillance and
 * recertification recur: each opening owes a visit of its own, which is also
 * what stops last year's completed surveillance closing this year's.
 */
export function visitToPlan(cycle: Pick<WorkflowCycle, "auditEvents">, to: State): string | null {
  const type = VISIT_FOR[to];
  if (!type) return null;
  const same = cycle.auditEvents.filter((a) => a.type === type);
  if (same.some((a) => a.status !== "COMPLETE")) return null;
  if ((type === "STAGE1" || type === "STAGE2") && same.length > 0) return null;
  return type;
}

/** States where nothing is waiting on anybody: live certificates and dead ends. */
const AT_REST: string[] = ["CERTIFIED", "SUSPENDED", "WITHDRAWN", "REFUSED"];

/**
 * Whose desk the cycle is on: the roles that can take it forward, and the
 * people holding one who are not kept out by impartiality. An empty `people`
 * with roles named is a file nobody in the body can move.
 */
export function nextActors<P extends Actor>(cycle: WorkflowCycle, people: P[]): { roles: Role[]; people: P[] } {
  if (AT_REST.includes(cycle.state)) return { roles: [], people: [] };
  const moves = (TRANSITIONS[cycle.state as State] ?? []).filter((t) => !t.destructive);
  const roles = [...new Set(moves.flatMap((t) => t.roles))];
  const free = (actor: P, held: Role[]) => {
    const ctx = { cycle, actor };
    // Someone who holds another qualifying role is not acting as reviewer or decider.
    if (held.every((r) => r === "TECHNICAL_REVIEWER")) return impartialityBlock(ctx, "TECHNICAL") === null;
    if (held.every((r) => r === "DECISION_MAKER")) return impartialityBlock(ctx, "DECISION") === null;
    return true;
  };
  return {
    roles,
    people: people.filter((p) =>
      moves.some((t) => {
        const held = t.roles.filter((r) => p.roles.includes(r));
        return held.length > 0 && free(p, held);
      }),
    ),
  };
}
