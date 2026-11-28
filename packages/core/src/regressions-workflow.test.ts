import { test } from "node:test";
import assert from "node:assert/strict";
import { computeAudit, baseDays, TABLES } from "./manday/index.ts";
import type { AuditInput } from "./manday/types.ts";
import { check, type WorkflowCycle } from "./workflow.ts";

/** Bug-hunt repros. Each asserts the compliant behaviour; a failure is a live bug. */

const input = (o: Partial<AuditInput> = {}): AuditInput => ({
  schemes: [{ scheme: "ISO9001" }],
  sites: [{ id: "s1", name: "HQ", employees: 2000, isHeadOffice: true }],
  shifts: { count: 1, identical: true },
  adjustments: [],
  integrated: false,
  ...o,
});

test("BUG: a justified TOTAL override slips under the IAF MD 5 30% reduction floor without any cap or warning", () => {
  const table = baseDays(TABLES.ISO9001, 2000);
  const d = computeAudit(input({ overrides: [{ target: "TOTAL", value: 1, by: "SM", justification: "commercial" }] }));
  const floor = table * 0.7;
  const flagged = d.warnings.some((w) => /30%|floor|below|exceeds/i.test(w));
  assert.ok(d.initial >= floor || flagged, `table ${table}d, initial ${d.initial}d, warnings: ${d.warnings.join(" | ")}`);
});

test("BUG: a stage override to a negative or zero duration is accepted verbatim", () => {
  const d = computeAudit(input({ overrides: [{ target: "SURVEILLANCE", value: -3, by: "SM", justification: "x" }] }));
  assert.ok(d.stages.SURVEILLANCE >= 1, `SURVEILLANCE = ${d.stages.SURVEILLANCE}`);
});

test("BUG: the workflow lets a Stage 2 that ended before Stage 1 carry the cycle to technical review (§9.3.1)", () => {
  const visit = (type: string, end: string, id: string) => ({
    id, type, status: "COMPLETE", actualEnd: new Date(end),
    team: [{ userId: "kamal", role: "TEAM_LEADER" }], findings: [],
  });
  const cycle: WorkflowCycle = {
    state: "STAGE2",
    forms: ["s1", "s2"].map((scope) => ({ templateKey: "audit-report", scope, submittedAt: new Date() })),
    aprs: [], proposals: [], reviews: [], risks: [], certificate: null,
    auditEvents: [visit("STAGE1", "2026-03-01", "s1"), visit("STAGE2", "2026-01-15", "s2")],
  };
  assert.notEqual(check({ cycle, actor: { id: "kamal", roles: ["AUDITOR"] } }, "TECHNICAL_REVIEW"), null);
});
