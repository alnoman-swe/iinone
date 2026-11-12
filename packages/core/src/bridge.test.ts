import { test } from "node:test";
import assert from "node:assert/strict";

import { applicationToCycle, prefillApplication, prefillAuditPlan, prefillAuditReport, suggestApr } from "./bridge.ts";
import { AUDIT_PLAN_FORM } from "./forms.ts";
import { lintSchema, bumpVersion, hasErrors, type FormSchema } from "./forms.ts";
import type { AuditInput } from "./manday/types.ts";

const input = (o: Partial<AuditInput> = {}): AuditInput => ({
  schemes: [{ scheme: "ISO9001" }, { scheme: "ISO22000" }],
  sites: [{ id: "hq", name: "HQ", employees: 260, isHeadOffice: true }],
  shifts: { count: 1, identical: true },
  adjustments: [],
  integrated: false,
  ...o,
});

test("the application suggests the programme, each with its reason", () => {
  const data = {
    effectiveEmployees: 234,
    shiftCount: 2,
    shiftsIdentical: "No",
    haccpStudies: 3,
    integrated: "Yes",
    standards: ["ISO9001", "ISO22000"],
    interpreterNeeded: "No",
    designInScope: "Yes",
    remotePossible: "Yes",
  };
  const suggestions = suggestApr(data, 260);
  const ids = suggestions.map((s) => s.id);
  assert.deepEqual(ids, ["effective", "shifts", "haccp", "integrated", "DESIGN_ACTIVITY", "REMOTE_ICT"]);
  assert.ok(suggestions.every((s) => s.because.length > 0));

  const applied = suggestions.reduce((i, s) => s.apply(i), input());
  assert.equal(applied.effectiveEmployees?.value, 234);
  assert.deepEqual(applied.shifts, { count: 2, identical: false });
  assert.equal(applied.schemes.find((s) => s.scheme === "ISO22000")?.haccpStudies, 3);
  assert.equal(applied.integrated, true);
  assert.deepEqual(applied.adjustments, ["DESIGN_ACTIVITY", "REMOTE_ICT"]);
  assert.ok(suggestions.every((s) => s.applied(applied)));
});

test("suggestions are skipped when the application does not speak to them", () => {
  assert.deepEqual(suggestApr({}, 100), []);
  // A declared headcount equal to the sites' total is not a suggestion.
  assert.deepEqual(suggestApr({ effectiveEmployees: 100 }, 100), []);
  // Integration is only meaningful with two or more standards.
  assert.deepEqual(suggestApr({ integrated: "Yes", standards: ["ISO9001"] }, 100), []);
});

test("applying a suggestion twice changes nothing", () => {
  const [s] = suggestApr({ interpreterNeeded: "Yes" }, 100);
  const once = s.apply(input());
  assert.deepEqual(s.apply(once), once);
});

test("a submitted application fills the cycle's blanks and never overwrites its scope", () => {
  const data = { scopeStatement: "Manufacture of widgets.", standards: ["ISO9001", "ISO45001"] };
  const blank = applicationToCycle(data, { scopeStatement: "", schemes: "[]" });
  assert.equal(blank.scopeStatement, "Manufacture of widgets.");
  assert.deepEqual(JSON.parse(blank.schemes!), [{ scheme: "ISO9001" }, { scheme: "ISO45001" }]);

  const kept = applicationToCycle(data, {
    scopeStatement: "Reviewed wording.",
    schemes: JSON.stringify([{ scheme: "ISO9001" }, { scheme: "ISO45001" }]),
  });
  assert.deepEqual(kept, {});
});

test("changing the standards keeps per-scheme detail already on the cycle", () => {
  const patch = applicationToCycle(
    { standards: ["ISO22000", "ISO9001"] },
    { scopeStatement: "x", schemes: JSON.stringify([{ scheme: "ISO22000", haccpStudies: 3 }]) },
  );
  assert.deepEqual(JSON.parse(patch.schemes!), [{ scheme: "ISO22000", haccpStudies: 3 }, { scheme: "ISO9001" }]);
});

test("application prefill reads the client record", () => {
  const data = prefillApplication(
    { name: "Acme", country: "BD", address: "1 Road", contactName: "A", contactEmail: "a@x", contactPhone: "1", naceCode: "10.1" },
    JSON.stringify([{ scheme: "ISO9001" }]),
  );
  assert.equal(data.legalName, "Acme");
  assert.deepEqual(data.standards, ["ISO9001"]);
});

test("audit report prefill reads the visit, its sample and its team", () => {
  const data = prefillAuditReport(
    {
      type: "STAGE2",
      plannedStart: new Date("2026-08-10T00:00:00Z"),
      plannedEnd: new Date("2026-08-13T00:00:00Z"),
      actualStart: null,
      actualEnd: null,
      sampledSiteIds: "a",
      team: [
        { role: "TEAM_LEADER", user: { name: "Kamal" } },
        { role: "AUDITOR", user: { name: "Nadia" } },
      ],
    },
    ["ISO 9001", "ISO 22000"],
    [
      { id: "a", name: "Plant", employees: 210 },
      { id: "b", name: "Store", employees: 24 },
    ],
    new Date("2026-08-17T00:00:00Z"),
  );
  assert.equal(data.auditType, "Stage 2");
  assert.equal(data.standards, "ISO 9001 and ISO 22000");
  assert.equal(data.leadAuditor, "Kamal");
  assert.equal(data.reportDate, "2026-08-17");
  assert.deepEqual(data.sitesVisited, [{ site: "Plant", date: "2026-08-10", employees: 210 }]);
  assert.equal((data.team as unknown[]).length, 2);
});

// ------------------------------------------------------------------ lint

const schema = (o: Partial<FormSchema> = {}): FormSchema => ({
  version: "1",
  title: "T",
  sections: [
    {
      id: "s1",
      title: "One",
      fields: [
        { id: "a", label: "A", type: "select", options: ["Yes", "No"] },
        { id: "b", label: "B", type: "text", visibleWhen: { field: "a", in: ["Yes"] } },
      ],
    },
  ],
  ...o,
});

test("a sound template lints clean", () => {
  assert.deepEqual(lintSchema(schema()), []);
});

test("lint catches the mistakes a compiler would", () => {
  const broken = schema({
    sections: [
      {
        id: "s1",
        title: "One",
        fields: [
          { id: "a", label: "A", type: "select", options: [] },
          { id: "a", label: "Dup", type: "text" },
          { id: "t", label: "T", type: "table", columns: [] },
          { id: "c", label: "C", type: "text", visibleWhen: { field: "gone", in: ["x"] } },
          { id: "d", label: "D", type: "text", visibleWhen: { field: "a", in: [] } },
          { id: "e", label: "E", type: "text", visibleWhen: { field: "e", in: ["x"] } },
          { id: "f", label: "", type: "text" },
        ],
      },
      { id: "s2", title: "", fields: [] },
    ],
  });
  const issues = lintSchema(broken);
  assert.ok(hasErrors(issues));
  const messages = issues.map((i) => i.message).join("\n");
  assert.match(messages, /Duplicate question id/);
  assert.match(messages, /offers no choices/);
  assert.match(messages, /table with no columns/);
  assert.match(messages, /no longer exists/);
  assert.match(messages, /no values/);
  assert.match(messages, /revealed by itself/);
  assert.match(messages, /no wording/);
  assert.match(messages, /has no title/);
  assert.match(messages, /has no questions/);
});

test("a reveal value the source does not offer is a warning, not an error", () => {
  const s = schema();
  s.sections[0].fields[1].visibleWhen = { field: "a", in: ["Maybe"] };
  const issues = lintSchema(s);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].level, "warning");
  assert.equal(hasErrors(issues), false);
});

test("version bump raises the trailing number", () => {
  assert.equal(bumpVersion("2026.1"), "2026.2");
  assert.equal(bumpVersion("3"), "4");
  assert.equal(bumpVersion("v1-draft"), "v1-draft.2");
  assert.equal(bumpVersion(""), "1.2");
});

test("a blank audit plan starts from the visit: objectives, scope, criteria, timetable, team", () => {
  const data = prefillAuditPlan(
    {
      type: "SURVEILLANCE",
      plannedStart: new Date("2027-03-01T00:00:00Z"),
      plannedEnd: new Date("2027-03-02T00:00:00Z"),
      actualStart: null,
      actualEnd: null,
      sampledSiteIds: "a",
      team: [{ role: "TEAM_LEADER", user: { name: "Kamal" } }],
      days: [
        { date: new Date("2027-03-01T00:00:00Z"), siteId: "a" },
        { date: new Date("2027-03-02T00:00:00Z"), siteId: null },
      ],
    },
    ["ISO 9001", "ISO 14001"],
    [{ id: "a", name: "Gazipur plant", employees: 120 }],
    "Manufacture of corrugated packaging",
  );
  assert.equal(String(data.objectives).split("\n").length, 4, "the four §9.2.1.2 objectives");
  assert.match(String(data.scope), /corrugated packaging[\s\S]*Gazipur plant/);
  assert.match(String(data.criteria), /ISO 14001[\s\S]*documented management system/);
  assert.equal(data.auditMode, "Combined");
  assert.deepEqual((data.schedule as { site: string }[]).map((r) => r.site), ["Gazipur plant", "Remote"]);
  assert.equal(data.planner, "Kamal");
  // Every prefilled id is a real field in the shipped plan template.
  const ids = new Set(AUDIT_PLAN_FORM.sections.flatMap((s) => s.fields.map((f) => f.id)));
  for (const k of Object.keys(data)) assert.ok(ids.has(k), `${k} is a field of the plan`);
  assert.equal(hasErrors(lintSchema(AUDIT_PLAN_FORM)), false);
});
