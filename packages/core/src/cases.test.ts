import { test } from "node:test";
import assert from "node:assert/strict";
import { caseReference, closeBlock, independenceBlock, nextSteps, type ClosingCase } from "./cases.ts";

const cycle = {
  auditEvents: [{ team: [{ userId: "kamal" }] }],
  reviews: [
    { type: "TECHNICAL", reviewerId: "tanvir" },
    { type: "DECISION", reviewerId: "rashed" },
    { type: "APPLICATION", reviewerId: "farhana" },
  ],
};

test("an appeal is handled and decided by nobody who audited, reviewed or decided (§9.7.2, §9.7.7)", () => {
  const appeal = { kind: "APPEAL", cycle };
  for (const who of ["kamal", "tanvir", "rashed"]) {
    assert.match(independenceBlock(appeal, who, "handle") ?? "", /cannot handle/, who);
    assert.match(independenceBlock(appeal, who, "decide") ?? "", /not previously involved/, who);
  }
  // The application reviewer took no part in the audit or the decision.
  assert.equal(independenceBlock(appeal, "farhana", "handle"), null);
});

test("a complaint about a named person keeps that person out of it (§9.8.9)", () => {
  assert.match(independenceBlock({ kind: "COMPLAINT", subjectUserId: "sara" }, "sara", "decide") ?? "", /§9\.8\.9/);
  assert.equal(independenceBlock({ kind: "COMPLAINT", subjectUserId: "sara" }, "imran", "decide"), null);
});

const decided = (o: Partial<ClosingCase> = {}): ClosingCase => ({
  kind: "COMPLAINT",
  status: "DECIDED",
  outcome: "NOT_UPHELD",
  correctiveAction: "",
  aboutClient: false,
  referredToClientAt: null,
  publicDisclosure: "NOT_AGREED",
  ...o,
});

test("closing needs a decision, the corrective action if upheld, the referral and the publication choice", () => {
  assert.match(closeBlock(decided({ status: "INVESTIGATING" })) ?? "", /decision/);
  assert.match(closeBlock(decided({ outcome: "UPHELD" })) ?? "", /corrective action/);
  assert.equal(closeBlock(decided({ outcome: "UPHELD", correctiveAction: "Auditor briefed" })), null);
  assert.match(closeBlock(decided({ aboutClient: true })) ?? "", /Refer this complaint/);
  assert.equal(closeBlock(decided({ aboutClient: true, referredToClientAt: new Date() })), null);
  assert.match(closeBlock(decided({ publicDisclosure: "" })) ?? "", /made public/);
  // A case found not valid closes on its reasons alone.
  assert.equal(closeBlock(decided({ outcome: "NOT_VALID", aboutClient: true, publicDisclosure: "" })), null);
  // An appeal has no publication or referral step.
  assert.equal(closeBlock(decided({ kind: "APPEAL", publicDisclosure: "" })), null);
});

test("the next steps offered follow the state", () => {
  const s = (status: string) => nextSteps({ status, kind: "COMPLAINT", aboutClient: true, referredToClientAt: null, outcome: "" });
  assert.deepEqual(s("RECEIVED"), { validate: true, update: true, decide: false, refer: false, close: false });
  assert.deepEqual(s("INVESTIGATING"), { validate: false, update: true, decide: true, refer: true, close: false });
  assert.equal(s("CLOSED").close, false);
});

test("references read on a letter", () => {
  assert.equal(caseReference("APPEAL", 2026, 3), "APL-2026-003");
  assert.equal(caseReference("COMPLAINT", 2026, 14), "CMP-2026-014");
});
