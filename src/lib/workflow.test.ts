import { test } from "node:test";
import assert from "node:assert/strict";

import { check, offers, type Ctx, type WorkflowCycle } from "./workflow.ts";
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
  assert.match(reason ?? "", /Requires the DECISION_MAKER role/);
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
    { state: "TECHNICAL_REVIEW", auditEvents: [audit("STAGE2", ["alice"])] },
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
      ],
    },
    "carol",
    ["DECISION_MAKER"],
  );
  assert.equal(check(c, "CERTIFIED"), null);
});

test("an open minor does not block the decision", () => {
  const c = ctx(
    {
      state: "DECISION",
      auditEvents: [audit("STAGE2", ["alice"], [{ type: "MINOR", status: "OPEN" }])],
      reviews: [
        { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "bob", auditEventId: null },
      ],
    },
    "carol",
    ["DECISION_MAKER"],
  );
  assert.equal(check(c, "CERTIFIED"), null);
});

test("contracting requires a documented impartiality risk assessment", () => {
  const base = { state: "PROPOSAL", proposals: [{ status: "SENT" }] };
  const without = ctx(base, "u1", ["SALES"]);
  assert.match(check(without, "CONTRACTED") ?? "", /impartiality risk assessment/);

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
    { state: "APPLICATION", forms: [{ templateKey: "application", submittedAt: null }] },
    "u1",
    ["SALES"],
  );
  assert.equal(check(started, "APPLICATION_REVIEW"), null);
});

test("a different template does not satisfy the application gate", () => {
  const c = ctx(
    { state: "APPLICATION", forms: [{ templateKey: "audit-report", submittedAt: null }] },
    "u1",
    ["SALES"],
  );
  assert.match(check(c, "APPLICATION_REVIEW") ?? "", /No application form/);
});

test("terminal states offer nothing", () => {
  assert.equal(offers(ctx({ state: "WITHDRAWN" }, "u1", ["ADMIN"])).length, 0);
});
