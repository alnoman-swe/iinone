import { test } from "node:test";
import assert from "node:assert/strict";

import {
  clientFindingPatch,
  clientMayEditForm,
  acceptanceSignature,
  clientProposalDecision,
  clientTodos,
  isStaff,
  ownsCycle,
  sitesLocked,
  type PortalCycle,
} from "./portal.ts";

const client = (organizationId: string | null) => ({ roles: ["CLIENT" as const], organizationId });

const cycle = (o: Partial<PortalCycle> = {}): PortalCycle => ({
  state: "APPLICATION",
  forms: [],
  proposals: [],
  auditEvents: [],
  ...o,
});

// ------------------------------------------------------------------ ownership

test("a client reaches their own organisation's cycle", () => {
  assert.equal(ownsCycle(client("org-a"), { organizationId: "org-a" }), true);
});

test("a client cannot reach another organisation's cycle", () => {
  assert.equal(ownsCycle(client("org-a"), { organizationId: "org-b" }), false);
});

test("a client with no organisation reaches nothing", () => {
  assert.equal(ownsCycle(client(null), { organizationId: "org-a" }), false);
});

test("staff do not pass the client ownership check", () => {
  const auditor = { roles: ["AUDITOR" as const], organizationId: "org-a" };
  assert.equal(ownsCycle(auditor, { organizationId: "org-a" }), false);
});

test("isStaff separates the certification body from its clients", () => {
  assert.equal(isStaff(["CLIENT"]), false);
  assert.equal(isStaff(["AUDITOR"]), true);
  assert.equal(isStaff([]), false);
});

// -------------------------------------------------------------------- findings

test("a client response can never close its own non-conformity", () => {
  const patch = clientFindingPatch({
    correction: "Reprinted the labels",
    rootCause: "Procedure not issued to the line",
    correctiveAction: "Added to induction training",
  });
  assert.equal(patch.status, "RESPONDED");
  assert.equal(patch.closedAt, null);
});

test("a client cannot smuggle a status through the response payload", () => {
  const patch = clientFindingPatch({
    correction: "x",
    rootCause: "y",
    correctiveAction: "z",
    // @ts-expect-error the extra key must be ignored, not spread through
    status: "CLOSED",
  });
  assert.equal(patch.status, "RESPONDED");
});

// -------------------------------------------------------------------- proposal

test("only an issued proposal can be decided", () => {
  assert.deepEqual(clientProposalDecision({ status: "DRAFT" }, "ACCEPTED"), {
    error: "This proposal is not awaiting your decision.",
  });
  assert.deepEqual(clientProposalDecision({ status: "SENT" }, "ACCEPTED"), { status: "ACCEPTED" });
});

test("a proposal decision is limited to accept or decline", () => {
  const out = clientProposalDecision({ status: "SENT" }, "WITHDRAWN");
  assert.deepEqual(out, { error: "A proposal can only be accepted or declined." });
});

test("an acceptance needs a name, a drawn mark and explicit consent", () => {
  const ok = { signerName: "  Jane   Doe ", signerTitle: "CEO", signature: "data:image/png;base64,iVBORw0KGgo=", consent: true };
  assert.deepEqual(acceptanceSignature(ok), { signerName: "Jane Doe", signerTitle: "CEO", signature: ok.signature });
  assert.ok("error" in acceptanceSignature({ ...ok, signerName: " " }));
  assert.ok("error" in acceptanceSignature({ ...ok, signature: "" }));
  assert.ok("error" in acceptanceSignature({ ...ok, signature: "data:image/svg+xml;base64,PHN2Zz4=" }));
  assert.ok("error" in acceptanceSignature({ ...ok, signature: `data:image/png;base64,${"A".repeat(200_000)}` }));
  assert.ok("error" in acceptanceSignature({ ...ok, consent: false }));
});

// ----------------------------------------------------------------------- sites

test("sites lock once an APR is approved", () => {
  assert.equal(sitesLocked([{ status: "DRAFT" }]), false);
  assert.equal(sitesLocked([{ status: "DRAFT" }, { status: "APPROVED" }]), true);
});

// ----------------------------------------------------------------------- todos

const labels = (c: PortalCycle) => clientTodos(c).map((t) => t.label);

test("an unsubmitted application is the first thing asked of a client", () => {
  assert.deepEqual(labels(cycle()), ["Complete and submit your application"]);
});

test("every todo points at the section that clears it", () => {
  const c = cycle({
    proposals: [{ status: "SENT" }],
    auditEvents: [{ findings: [{ status: "OPEN" }] }],
  });
  assert.deepEqual(
    clientTodos(c).map((t) => t.section),
    ["application", "", "findings"],
  );
});

test("a submitted application stops being asked for", () => {
  const c = cycle({ forms: [{ templateKey: "application", submittedAt: new Date() }] });
  assert.deepEqual(labels(c), []);
});

test("a closed cycle asks nothing of the client", () => {
  assert.deepEqual(labels(cycle({ state: "REFUSED" })), []);
});

test("open findings are counted, responded ones are not", () => {
  const c = cycle({
    forms: [{ templateKey: "application", submittedAt: new Date() }],
    auditEvents: [
      { findings: [{ status: "OPEN" }, { status: "RESPONDED" }, { status: "OPEN" }] },
    ],
  });
  assert.deepEqual(labels(c), ["Respond to 2 open findings"]);
});

test("one open finding reads in the singular", () => {
  const c = cycle({
    forms: [{ templateKey: "application", submittedAt: new Date() }],
    auditEvents: [{ findings: [{ status: "OPEN" }] }],
  });
  assert.deepEqual(labels(c), ["Respond to 1 open finding"]);
});

test("an issued proposal is surfaced to the client", () => {
  const c = cycle({
    forms: [{ templateKey: "application", submittedAt: new Date() }],
    proposals: [{ status: "SENT" }],
  });
  assert.deepEqual(labels(c), ["Review the proposal we have issued"]);
});

// ------------------------------------------------------------ form templates

test("a client may fill the application and nothing else", () => {
  assert.equal(clientMayEditForm("application"), true);
  assert.equal(clientMayEditForm("audit-report"), false);
  assert.equal(clientMayEditForm("technical-review"), false);
});

test("a lead is not yet asked for an application", () => {
  assert.deepEqual(labels(cycle({ state: "LEAD" })), []);
});
