import { test } from "node:test";
import assert from "node:assert/strict";

import { check, findingCloseBlock, nextActors, offers, visitToPlan, planBlock, reachedAt, reviewBlock, type Ctx, type WorkflowCycle } from "./workflow.ts";
import type { Role } from "./domain.ts";

const cycle = (o: Partial<WorkflowCycle> = {}): WorkflowCycle => ({
  state: "LEAD",
  forms: [],
  aprs: [],
  proposals: [],
  auditEvents: [],
  reviews: [],
  risks: [],
  certificate: null,
  ...o,
});

const ctx = (c: Partial<WorkflowCycle>, id: string, roles: Role[]): Ctx => ({
  cycle: cycle(c),
  actor: { id, roles },
});

const audit = (type: string, team: string[], findings: { type: string; status: string }[] = []) => ({
  id: type,
  type,
  status: "COMPLETE",
  team: team.map((userId) => ({ userId, role: "AUDITOR" })),
  findings,
});

test("a role that owns no transition is refused with a reason", () => {
  const reason = check(ctx({ state: "DECISION" }, "u1", ["SALES"]), "CERTIFIED");
  assert.match(reason ?? "", /Requires the Certification Decision Maker role/);
});

test("the auditor cannot technically review their own audit", () => {
  const c = ctx(
    { state: "TECHNICAL_REVIEW", auditEvents: [audit("STAGE2", ["alice"])] },
    "alice",
    ["TECHNICAL_REVIEWER"],
  );
  assert.match(check(c, "DECISION") ?? "", /cannot be carried out by a member of the audit team/);
});

test("an independent technical reviewer may proceed", () => {
  const c = ctx(
    {
      state: "TECHNICAL_REVIEW",
      auditEvents: [audit("STAGE2", ["alice"])],
      reviews: [{ type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null }],
    },
    "bob",
    ["TECHNICAL_REVIEWER"],
  );
  assert.equal(check(c, "DECISION"), null);
});

test("the decision maker may not be the technical reviewer", () => {
  const c = ctx(
    {
      state: "DECISION",
      auditEvents: [audit("STAGE2", ["alice"])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null },
      ],
    },
    "bob",
    ["DECISION_MAKER"],
  );
  assert.match(check(c, "CERTIFIED") ?? "", /other than the technical reviewer/);
});

test("an open major non-conformity blocks the certification decision", () => {
  const c = ctx(
    {
      state: "DECISION",
      auditEvents: [audit("STAGE2", ["alice"], [{ type: "MAJOR", status: "OPEN" }])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null },
      ],
    },
    "carol",
    ["DECISION_MAKER"],
  );
  assert.match(check(c, "CERTIFIED") ?? "", /major non-conformity/);
});

test("closing the major unblocks the decision", () => {
  const c = ctx(
    {
      state: "DECISION",
      auditEvents: [audit("STAGE2", ["alice"], [{ type: "MAJOR", status: "CLOSED" }])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null },
        { type: "DECISION", outcome: "APPROVED", reviewerId: "carol", auditEventId: null },
      ],
    },
    "carol",
    ["DECISION_MAKER"],
  );
  assert.equal(check(c, "CERTIFIED"), null);
});

test("a minor whose plan we have verified does not block the decision", () => {
  const c = ctx(
    {
      state: "DECISION",
      auditEvents: [audit("STAGE2", ["alice"], [{ type: "MINOR", status: "VERIFIED" }])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null },
        { type: "DECISION", outcome: "APPROVED", reviewerId: "carol", auditEventId: null },
      ],
    },
    "carol",
    ["DECISION_MAKER"],
  );
  assert.equal(check(c, "CERTIFIED"), null);
});

test("contracting requires a documented impartiality risk assessment", () => {
  const base = { state: "PROPOSAL", proposals: [{ status: "ACCEPTED" }] };
  const without = ctx(base, "u1", ["SALES"]);
  assert.match(check(without, "CONTRACTED") ?? "", /impartiality risk assessment/);
  // Sent is not accepted: acceptance is what drafts the invoices.
  const sent = ctx({ state: "PROPOSAL", proposals: [{ status: "SENT" }], risks: [{ status: "OPEN" }] }, "u1", ["SALES"]);
  assert.match(check(sent, "CONTRACTED") ?? "", /has not accepted the proposal/);

  const withRisk = ctx({ ...base, risks: [{ status: "OPEN" }] }, "u1", ["SALES"]);
  assert.equal(check(withRisk, "CONTRACTED"), null);
});

test("a proposal cannot be accepted before it is sent", () => {
  const c = ctx({ state: "PROPOSAL", risks: [{ status: "OPEN" }] }, "u1", ["SALES"]);
  assert.match(check(c, "CONTRACTED") ?? "", /No proposal has been sent/);
});

test("an unapproved APR cannot become a proposal", () => {
  const c = ctx({ state: "APR", aprs: [{ status: "DRAFT" }] }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(c, "PROPOSAL") ?? "", /approved by the scheme manager/);
});

test("offers always list every transition, blocked ones included", () => {
  const list = offers(ctx({ state: "CERTIFIED" }, "u1", ["ADMIN"]));
  assert.equal(list.length, 4);
  assert.equal(list.filter((o) => o.blockedBy === null).length, 2);
});

test("an application cannot be submitted before the form is started", () => {
  const without = ctx({ state: "APPLICATION" }, "u1", ["SALES"]);
  assert.match(check(without, "APPLICATION_REVIEW") ?? "", /No application form/);

  const started = ctx(
    { state: "APPLICATION", forms: [{ templateKey: "application", scope: "", submittedAt: null }] },
    "u1",
    ["SALES"],
  );
  assert.match(check(started, "APPLICATION_REVIEW") ?? "", /Submit the application form/);
  const submitted = ctx(
    { state: "APPLICATION", forms: [{ templateKey: "application", scope: "", submittedAt: new Date() }] },
    "u1",
    ["SALES"],
  );
  assert.equal(check(submitted, "APPLICATION_REVIEW"), null);
});

test("a different template does not satisfy the application gate", () => {
  const c = ctx(
    { state: "APPLICATION", forms: [{ templateKey: "audit-report", scope: "", submittedAt: null }] },
    "u1",
    ["SALES"],
  );
  assert.match(check(c, "APPLICATION_REVIEW") ?? "", /No application form/);
});

test("terminal states offer nothing", () => {
  assert.equal(offers(ctx({ state: "WITHDRAWN" }, "u1", ["ADMIN"])).length, 0);
});

// ---------------------------------------------------------------- reports and reviews

const report = (scope: string, submitted = true) => ({
  templateKey: "audit-report",
  scope,
  submittedAt: submitted ? new Date("2026-08-17") : null,
});

test("Stage 1 cannot start without a team leader on the visit", () => {
  const planned = { ...audit("STAGE1", []), status: "PLANNED" };
  const c = ctx({ state: "CONTRACTED", auditEvents: [planned] }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(c, "STAGE1") ?? "", /team leader/);

  const led = { ...planned, team: [{ userId: "kamal", role: "TEAM_LEADER" }] };
  assert.equal(check(ctx({ state: "CONTRACTED", auditEvents: [led] }, "u1", ["SCHEME_MANAGER"]), "STAGE1"), null);
});

test("a completed Stage 2 still needs its report submitted before technical review", () => {
  const base = { state: "STAGE2", auditEvents: [audit("STAGE2", ["kamal"])] };
  const unreported = ctx(base, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(unreported, "TECHNICAL_REVIEW") ?? "", /Submit the Stage 2 audit report/);

  const draft = ctx({ ...base, forms: [report("STAGE2", false)] }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(draft, "TECHNICAL_REVIEW") ?? "", /Submit the Stage 2 audit report/);

  const other = ctx({ ...base, forms: [report("STAGE1")] }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(other, "TECHNICAL_REVIEW") ?? "", /Submit the Stage 2 audit report/);

  const done = ctx({ ...base, forms: [report("STAGE2")] }, "u1", ["SCHEME_MANAGER"]);
  assert.equal(check(done, "TECHNICAL_REVIEW"), null);
});

test("technical review must be recorded before the cycle moves to decision", () => {
  const base = { state: "TECHNICAL_REVIEW", auditEvents: [audit("STAGE2", ["kamal"])] };
  const c = ctx(base, "tanvir", ["TECHNICAL_REVIEWER"]);
  assert.match(check(c, "DECISION") ?? "", /Record the technical review/);

  const recorded = ctx(
    { ...base, reviews: [{ type: "TECHNICAL", outcome: "APPROVED", reviewerId: "tanvir", auditEventId: null }] },
    "tanvir",
    ["TECHNICAL_REVIEWER"],
  );
  assert.equal(check(recorded, "DECISION"), null);
});

test("the certification decision must itself be recorded before granting", () => {
  const reviews = [{ type: "TECHNICAL", outcome: "APPROVED", reviewerId: "tanvir", auditEventId: null }];
  const base = { state: "DECISION", auditEvents: [audit("STAGE2", ["kamal"])], reviews };
  assert.match(check(ctx(base, "rashed", ["DECISION_MAKER"]), "CERTIFIED") ?? "", /Record the certification decision/);

  const decided = ctx(
    { ...base, reviews: [...reviews, { type: "DECISION", outcome: "APPROVED", reviewerId: "rashed", auditEventId: null }] },
    "rashed",
    ["DECISION_MAKER"],
  );
  assert.equal(check(decided, "CERTIFIED"), null);
});

test("surveillance closes only once every surveillance visit is complete and reported", () => {
  const visit = { ...audit("SURVEILLANCE", ["kamal"]), id: "sv1" };
  const none = ctx({ state: "SURVEILLANCE" }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(none, "CERTIFIED") ?? "", /Plan the surveillance audit/);

  const open = ctx({ state: "SURVEILLANCE", auditEvents: [{ ...visit, status: "PLANNED" }] }, "u1", ["SCHEME_MANAGER"]);
  assert.match(check(open, "CERTIFIED") ?? "", /not been reported as complete/);

  const done = ctx({ state: "SURVEILLANCE", auditEvents: [visit], forms: [report("sv1")] }, "u1", ["SCHEME_MANAGER"]);
  assert.equal(check(done, "CERTIFIED"), null);
});

test("a blocked offer says where on the record the gate is cleared", () => {
  const c = ctx({ state: "STAGE2", auditEvents: [audit("STAGE2", ["kamal"])] }, "u1", ["SCHEME_MANAGER"]);
  const offer = offers(c).find((o) => o.transition.to === "TECHNICAL_REVIEW")!;
  assert.equal(offer.where, "/audits");

  // A guard can point somewhere other than its transition's default tab.
  const p = ctx({ state: "PROPOSAL", proposals: [{ status: "ACCEPTED" }] }, "u1", ["SALES"]);
  const contracted = offers(p).find((o) => o.transition.to === "CONTRACTED")!;
  assert.match(contracted.blockedBy ?? "", /impartiality/);
  assert.equal(contracted.where, "");

  // A missing role is somebody else's queue, and carries no destination.
  const wrongRole = offers(ctx({ state: "APR" }, "u1", ["AUDITOR"]))[0];
  assert.equal(wrongRole.where, undefined);
});

test("reachedAt takes the latest arrival at each state", () => {
  const dates = reachedAt([
    { toState: "APPLICATION", at: new Date("2026-01-01") },
    { toState: "APPLICATION_REVIEW", at: new Date("2026-01-05") },
    { toState: "APPLICATION", at: new Date("2026-01-08") },
    { toState: "", at: new Date("2026-01-09") },
  ]);
  assert.equal(dates.APPLICATION?.toISOString().slice(0, 10), "2026-01-08");
  assert.equal(dates.APPLICATION_REVIEW?.toISOString().slice(0, 10), "2026-01-05");
  assert.equal(dates.APR, undefined);
});

const at = (s: string) => new Date(`${s}T00:00:00Z`);
const reportOf = (scope: string) => ({ templateKey: "audit-report", scope, submittedAt: at("2025-01-01") });

test("a refusal recorded after an approval stands", () => {
  const c = ctx(
    {
      state: "TECHNICAL_REVIEW",
      auditEvents: [audit("STAGE2", ["alice"])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null, createdAt: at("2025-01-02") },
        { type: "TECHNICAL", outcome: "REFUSED", reviewerId: "bob", auditEventId: null, createdAt: at("2025-01-03") },
      ],
    },
    "bob",
    ["TECHNICAL_REVIEWER"],
  );
  assert.match(check(c, "DECISION") ?? "", /Record the technical review/);
});

test("recertification needs a decision recorded after its own audit", () => {
  const recert = { ...audit("RECERTIFICATION", ["alice"]), actualEnd: at("2027-11-01") };
  const base = { state: "RECERTIFICATION" as const, auditEvents: [recert], forms: [reportOf("RECERTIFICATION")] };
  const old = { type: "DECISION", outcome: "APPROVED", reviewerId: "dan", auditEventId: null, createdAt: at("2025-01-01") };
  assert.match(check(ctx({ ...base, reviews: [old] }, "dan", ["DECISION_MAKER"]), "CERTIFIED") ?? "", /recertification decision/);
  const fresh = { ...old, createdAt: at("2027-11-05") };
  assert.equal(check(ctx({ ...base, reviews: [old, fresh] }, "dan", ["DECISION_MAKER"]), "CERTIFIED"), null);
  // Decided after the audit days but before the report existed: not a decision on the report (§9.5.1).
  const lateReport = { ...base, forms: [{ ...reportOf("RECERTIFICATION"), submittedAt: at("2027-11-10") }] };
  assert.match(check(ctx({ ...lateReport, reviews: [fresh] }, "dan", ["DECISION_MAKER"]), "CERTIFIED") ?? "", /recertification decision/);
});

test("an expired certificate cannot be reinstated from suspension", () => {
  const c = ctx({ state: "SUSPENDED", certificate: { status: "EXPIRED" } }, "dan", ["DECISION_MAKER"]);
  assert.match(check(c, "CERTIFIED") ?? "", /expired while suspended/);
  assert.equal(check(ctx({ state: "SUSPENDED", certificate: { status: "SUSPENDED" } }, "dan", ["DECISION_MAKER"]), "CERTIFIED"), null);
});

test("only an independent person may record the technical review or decision", () => {
  const audited = { state: "TECHNICAL_REVIEW", auditEvents: [audit("STAGE2", ["alice"])] };
  assert.match(reviewBlock(ctx(audited, "alice", ["TECHNICAL_REVIEWER"]), "TECHNICAL") ?? "", /member of the audit team/);
  // Recorded before the stage, it would approve an audit that has not happened.
  assert.match(reviewBlock(ctx({ state: "CONTRACTED" }, "bob", ["TECHNICAL_REVIEWER"]), "TECHNICAL") ?? "", /recorded at "Technical review"/);
  assert.match(reviewBlock(ctx(audited, "bob", ["SALES"]), "TECHNICAL") ?? "", /Requires the Technical Reviewer role/);
  assert.equal(reviewBlock(ctx(audited, "bob", ["TECHNICAL_REVIEWER"]), "TECHNICAL"), null);
  const reviewed = { ...audited, state: "DECISION", reviews: [{ type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null }] };
  assert.match(reviewBlock(ctx(reviewed, "bob", ["DECISION_MAKER"]), "DECISION") ?? "", /other than the technical reviewer/);
  assert.equal(reviewBlock(ctx({ ...audited, state: "APPLICATION_REVIEW" }, "alice", ["APP_REVIEWER"]), "APPLICATION"), null);
  assert.match(reviewBlock(ctx({}, "x", ["ADMIN"]), "BOGUS") ?? "", /Unknown review type/);
});

test("a non-conformity closes only on a full response", () => {
  const f = { type: "MAJOR", correction: "fixed", rootCause: "", correctiveAction: " " };
  assert.equal(findingCloseBlock(f), "Record the root cause, corrective action before closing this non-conformity.");
  assert.equal(findingCloseBlock({ ...f, rootCause: "x", correctiveAction: "y" }), null);
  assert.equal(findingCloseBlock({ type: "OFI", correction: "", rootCause: "", correctiveAction: "" }), null);
});

// ------------------------------------------- clause 9 decisions beyond granting

test("every decision on a certificate keeps out the people who audited it (§9.5.1.1)", () => {
  const audited = { auditEvents: [audit("STAGE2", ["kamal"])], certificate: { status: "ACTIVE" } };
  for (const [state, to] of [
    ["CERTIFIED", "SUSPENDED"],
    ["CERTIFIED", "WITHDRAWN"],
    ["SURVEILLANCE", "SUSPENDED"],
    ["SUSPENDED", "CERTIFIED"],
    ["SUSPENDED", "WITHDRAWN"],
    ["RECERTIFICATION", "WITHDRAWN"],
    ["DECISION", "REFUSED"],
  ] as const) {
    assert.match(check(ctx({ ...audited, state }, "kamal", ["DECISION_MAKER"]), to) ?? "", /audit team/, `${state} → ${to}`);
    assert.equal(check(ctx({ ...audited, state }, "rashed", ["DECISION_MAKER"]), to), null, `${state} → ${to} by an outsider`);
  }
});

const decidable = (o: Partial<WorkflowCycle>) =>
  ctx(
    {
      state: "DECISION",
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "tanvir", auditEventId: null },
        { type: "DECISION", outcome: "APPROVED", reviewerId: "rashed", auditEventId: null },
      ],
      ...o,
    },
    "rashed",
    ["DECISION_MAKER"],
  );

test("a minor without the client's correction plan blocks the decision (§9.5.2 c)", () => {
  const visit = audit("STAGE2", ["kamal"], [{ type: "MINOR", status: "OPEN" }]);
  assert.match(check(decidable({ auditEvents: [visit] }), "CERTIFIED") ?? "", /no correction plan/);
  // The client's answer is not enough: the body accepts the plan (§9.5.2 c).
  const answered = audit("STAGE2", ["kamal"], [{ type: "MINOR", status: "RESPONDED" }]);
  assert.match(check(decidable({ auditEvents: [answered] }), "CERTIFIED") ?? "", /no correction plan accepted/);
  const verified = audit("STAGE2", ["kamal"], [{ type: "MINOR", status: "VERIFIED" }]);
  assert.equal(check(decidable({ auditEvents: [verified] }), "CERTIFIED"), null);
});

test("a Stage 2 major verified more than six months after the audit means a new Stage 2 (§9.5.3.2)", () => {
  const stage2 = (closedAt: string) => ({
    ...audit("STAGE2", ["kamal"], [{ type: "MAJOR", status: "CLOSED", closedAt: new Date(closedAt) }]),
    actualEnd: new Date("2026-02-01"),
  });
  assert.equal(check(decidable({ auditEvents: [stage2("2026-07-15")] }), "CERTIFIED"), null);
  assert.match(check(decidable({ auditEvents: [stage2("2026-09-20")] }), "CERTIFIED") ?? "", /new Stage 2/);
});

test("an open appeal holds the decision; a closed one does not", () => {
  assert.match(check(decidable({ cases: [{ kind: "APPEAL", status: "INVESTIGATING" }] }), "CERTIFIED") ?? "", /appeal/);
  assert.equal(check(decidable({ cases: [{ kind: "APPEAL", status: "CLOSED" }, { kind: "COMPLAINT", status: "RECEIVED" }] }), "CERTIFIED"), null);
});

test("a lapsed certificate can be restored within six months of expiry, not after (§9.6.3.2.5)", () => {
  const recert = (expiry: Date) =>
    ctx(
      {
        state: "RECERTIFICATION",
        certificate: { status: "EXPIRED", expiryDate: expiry },
        auditEvents: [{ ...audit("RECERTIFICATION", ["kamal"]), actualEnd: new Date() }],
        forms: [{ templateKey: "audit-report", scope: "RECERTIFICATION", submittedAt: new Date() }],
        reviews: [{ type: "DECISION", outcome: "APPROVED", reviewerId: "rashed", auditEventId: null, createdAt: new Date(Date.now() + 1000) }],
      },
      "rashed",
      ["DECISION_MAKER"],
    );
  const DAY = 86_400_000;
  assert.equal(check(recert(new Date(Date.now() - 40 * DAY)), "CERTIFIED"), null);
  assert.match(check(recert(new Date(Date.now() - 200 * DAY)), "CERTIFIED") ?? "", /more than six months/);
});

test("a surveillance that raised a major closes only after an independent decision (§9.6.1)", () => {
  const end = new Date("2027-03-01");
  const visit = { ...audit("SURVEILLANCE", ["kamal"], [{ type: "MAJOR", status: "CLOSED" }]), actualEnd: end };
  const base = { state: "SURVEILLANCE" as const, auditEvents: [visit], forms: [{ templateKey: "audit-report", scope: "SURVEILLANCE", submittedAt: end }] };
  assert.match(check(ctx(base, "farhana", ["SCHEME_MANAGER"]), "CERTIFIED") ?? "", /decision maker who was not on the audit team/);
  const decided = { ...base, reviews: [{ type: "DECISION", outcome: "APPROVED", reviewerId: "rashed", auditEventId: null, createdAt: new Date("2027-03-05") }] };
  assert.equal(check(ctx(decided, "farhana", ["SCHEME_MANAGER"]), "CERTIFIED"), null);
  // A clean surveillance needs no such review.
  const clean = { ...base, auditEvents: [{ ...visit, findings: [] }] };
  assert.equal(check(ctx(clean, "farhana", ["SCHEME_MANAGER"]), "CERTIFIED"), null);
});

test("an audit after Stage 1 needs a plan the client agreed (§9.2.3)", () => {
  const v = (type: string, sent: boolean, agreed: boolean) => ({
    type,
    planSentAt: sent ? new Date() : null,
    planAgreedAt: agreed ? new Date() : null,
  });
  assert.equal(planBlock(v("STAGE1", false, false)), null);
  assert.match(planBlock(v("STAGE2", false, false)) ?? "", /Submit the audit plan/);
  assert.match(planBlock(v("SURVEILLANCE", true, false)) ?? "", /not agreed/);
  assert.equal(planBlock(v("RECERTIFICATION", true, true)), null);
});

test("entering a stage plans the visit it owes, once", () => {
  const visit = (type: string, status: string) => ({ id: type, type, status, team: [], findings: [] });
  assert.equal(visitToPlan({ auditEvents: [] }, "CONTRACTED"), "STAGE1");
  assert.equal(visitToPlan({ auditEvents: [] }, "TECHNICAL_REVIEW"), null);
  // Returned from technical review: the Stage 2 already carried out stands.
  assert.equal(visitToPlan({ auditEvents: [visit("STAGE2", "COMPLETE")] }, "STAGE2"), null);
  // Year two owes its own surveillance; one already booked ahead is the one.
  assert.equal(visitToPlan({ auditEvents: [visit("SURVEILLANCE", "COMPLETE")] }, "SURVEILLANCE"), "SURVEILLANCE");
  assert.equal(
    visitToPlan({ auditEvents: [visit("SURVEILLANCE", "COMPLETE"), visit("SURVEILLANCE", "PLANNED")] }, "SURVEILLANCE"),
    null,
  );
});

test("the next actors are the role holders impartiality leaves free", () => {
  const person = (id: string, ...roles: Role[]) => ({ id, roles });
  const people = [
    person("kamal", "AUDITOR", "TECHNICAL_REVIEWER"),
    person("tanvir", "TECHNICAL_REVIEWER"),
    person("rashed", "DECISION_MAKER"),
    person("sara", "SALES"),
  ];
  const audited = { id: "a", type: "STAGE2", status: "COMPLETE", team: [{ userId: "kamal", role: "TEAM_LEADER" }], findings: [] };

  const review = nextActors(cycle({ state: "TECHNICAL_REVIEW", auditEvents: [audited] }), people);
  assert.deepEqual(review.roles, ["TECHNICAL_REVIEWER"]);
  assert.deepEqual(review.people.map((p) => p.id), ["tanvir"]);

  const reviews = [{ type: "TECHNICAL", outcome: "APPROVED", reviewerId: "rashed", auditEventId: null }];
  assert.deepEqual(nextActors(cycle({ state: "DECISION", auditEvents: [audited], reviews }), people).people, []);

  assert.deepEqual(nextActors(cycle({ state: "CERTIFIED" }), people), { roles: [], people: [] });
});
