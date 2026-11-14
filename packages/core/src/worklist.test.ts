import { test } from "node:test";
import assert from "node:assert/strict";

import { dueIn, forRoles, triage, within, type Task, type WorkCycle } from "./worklist.ts";
import type { Actor } from "./workflow.ts";

const NOW = new Date("2026-09-02T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const daysAhead = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

const cycle = (o: Partial<WorkCycle> = {}): WorkCycle => ({
  id: "c1",
  reference: "GRS-0001",
  clientName: "Acme Foods",
  updatedAt: daysAgo(3),
  state: "DECISION",
  forms: [],
  aprs: [],
  proposals: [],
  auditEvents: [],
  reviews: [],
  risks: [],
  certificate: null,
  ...o,
});

const actor = (roles: Actor["roles"], id = "u1"): Actor => ({ id, roles });

test("a transition the actor can take right now is actionable", () => {
  const { actionable, blocked } = triage(
    [cycle({ state: "LEAD" })],
    actor(["SALES"]),
    NOW,
  );

  assert.equal(actionable.length, 1);
  assert.equal(actionable[0].action, "Convert to application");
  assert.equal(actionable[0].waiting, 3);
  assert.deepEqual(blocked, []);
});

test("destructive transitions are never work waiting to be done", () => {
  // LEAD offers "Convert to application" and "Mark lost". Only the first is work.
  const { actionable } = triage([cycle({ state: "LEAD" })], actor(["SALES"]), NOW);
  assert.deepEqual(
    actionable.map((a) => a.action),
    ["Convert to application"],
  );
});

test("a guard refusal is an impediment and is reported verbatim", () => {
  const { actionable, blocked } = triage(
    [cycle({ state: "APR", aprs: [{ status: "DRAFT" }] })],
    actor(["SCHEME_MANAGER"]),
    NOW,
  );

  assert.deepEqual(actionable, []);
  assert.equal(blocked.length, 1);
  assert.deepEqual(blocked[0].reasons, [
    "The audit programme must be approved by the scheme manager first.",
  ]);
});

test("a cycle refused only because of the actor's role is somebody else's queue", () => {
  // APR -> PROPOSAL requires SCHEME_MANAGER or SALES. An auditor is neither, so
  // this cycle is not their work and is not stuck either.
  const { actionable, blocked } = triage(
    [cycle({ state: "APR", aprs: [{ status: "APPROVED" }] })],
    actor(["AUDITOR"]),
    NOW,
  );

  assert.deepEqual(actionable, []);
  assert.deepEqual(blocked, []);
});

test("terminal states produce no work at all", () => {
  const { actionable, blocked } = triage(
    [cycle({ state: "WITHDRAWN" }), cycle({ id: "c2", state: "REFUSED" })],
    actor(["DECISION_MAKER"]),
    NOW,
  );

  assert.deepEqual(actionable, []);
  assert.deepEqual(blocked, []);
});

test("impartiality keeps a decision off the queue of someone who audited it", () => {
  const audited = cycle({
    state: "DECISION",
    auditEvents: [
      { id: "a1", type: "STAGE2", status: "COMPLETE", team: [{ userId: "u1", role: "AUDITOR" }], findings: [] },
    ],
    reviews: [
      { type: "TECHNICAL", outcome: "APPROVED", reviewerId: "u9", auditEventId: null },
      { type: "DECISION", outcome: "APPROVED", reviewerId: "u2", auditEventId: null },
    ],
  });

  const conflicted = triage([audited], actor(["DECISION_MAKER"], "u1"), NOW);
  assert.deepEqual(conflicted.actionable, []);
  assert.match(conflicted.blocked[0].reasons[0], /cannot be carried out by a member of the audit team/);

  const clean = triage([audited], actor(["DECISION_MAKER"], "u2"), NOW);
  assert.equal(clean.actionable.length, 1);
  assert.equal(clean.actionable[0].action, "Grant certification");
});

test("the longest-waiting work sorts first", () => {
  const { actionable } = triage(
    [
      cycle({ id: "new", reference: "GRS-NEW", state: "LEAD", updatedAt: daysAgo(1) }),
      cycle({ id: "old", reference: "GRS-OLD", state: "LEAD", updatedAt: daysAgo(40) }),
    ],
    actor(["SALES"]),
    NOW,
  );

  assert.deepEqual(
    actionable.map((a) => a.reference),
    ["GRS-OLD", "GRS-NEW"],
  );
});

/* ---- tasks ---- */

const task = (o: Partial<Task> = {}): Task => ({
  id: "t1",
  kind: "INVOICE",
  title: "Invoice overdue",
  detail: "",
  href: "/invoices",
  roles: ["ADMIN"],
  due: null,
  dueIn: null,
  ...o,
});

test("dueIn counts whole days either side of the date", () => {
  assert.equal(dueIn(daysAhead(5), NOW), 5);
  assert.equal(dueIn(daysAgo(5), NOW), -5);
  assert.equal(dueIn(null, NOW), null);
});

test("tasks are filtered to the actor's roles and sorted by urgency", () => {
  const list = [
    task({ id: "later", dueIn: 5 }),
    task({ id: "undated", dueIn: null }),
    task({ id: "overdue", dueIn: -9 }),
    task({ id: "not-mine", roles: ["AUDITOR"], dueIn: -30 }),
  ];

  assert.deepEqual(
    forRoles(list, ["ADMIN"]).map((t) => t.id),
    ["overdue", "later", "undated"],
  );
});

test("a task matching any one of several roles is included once", () => {
  const list = [task({ roles: ["ADMIN", "SALES"] })];
  assert.equal(forRoles(list, ["ADMIN", "SALES"]).length, 1);
});

/* ---- this week ---- */

test("the week window excludes the past and anything beyond the horizon", () => {
  const at = (d: Date, id: string) => ({
    id,
    kind: "AUDIT" as const,
    title: "",
    detail: "",
    href: "",
    at: d,
  });

  const rows = within(
    [at(daysAgo(1), "yesterday"), at(daysAhead(9), "far"), at(daysAhead(3), "soon"), at(daysAhead(1), "tomorrow")],
    NOW,
  );

  assert.deepEqual(rows.map((r) => r.id), ["tomorrow", "soon"]);
});

test("a certified client is work only when its next audit is coming due", () => {
  const sm = actor(["SCHEME_MANAGER"]);
  const certified = (due: WorkCycle["due"]) => cycle({ state: "CERTIFIED", due });
  const far = { type: "SURVEILLANCE", dueDate: daysAhead(200), daysRemaining: 200 };
  const near = { type: "SURVEILLANCE", dueDate: daysAhead(40), daysRemaining: 40 };
  const lapsing = { type: "EXPIRY", dueDate: daysAhead(30), daysRemaining: 30 };

  assert.deepEqual(triage([certified(undefined), certified(far)], sm, NOW).actionable, []);

  const soon = triage([certified(near)], sm, NOW).actionable;
  assert.deepEqual(soon.map((a) => a.to), ["SURVEILLANCE"]);
  assert.equal(soon[0].due, near.dueDate);

  assert.deepEqual(triage([certified(lapsing)], sm, NOW).actionable.map((a) => a.to), ["RECERTIFICATION"]);
});
