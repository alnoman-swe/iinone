import { test } from "node:test";
import assert from "node:assert/strict";

import { computeAudit, computeScheme, resolveTables, sampleSize, siteSample, round05 } from "./index.ts";
import { TABLES, baseDays } from "./tables.ts";
import { computeFees } from "./fees.ts";
import type { AuditInput, Site } from "./types.ts";

const site = (o: Partial<Site> & { employees: number }): Site => ({
  id: o.id ?? "s1",
  name: o.name ?? "Main plant",
  isHeadOffice: o.isHeadOffice ?? true,
  ...o,
});

const input = (o: Partial<AuditInput> = {}): AuditInput => ({
  schemes: [{ scheme: "ISO9001" }],
  sites: [site({ employees: 180 })],
  shifts: { count: 1, identical: true },
  adjustments: [],
  integrated: false,
  ...o,
});

test("table lookup respects band boundaries", () => {
  const qms = TABLES.ISO9001;
  assert.equal(baseDays(qms, 5), 1.5);
  assert.equal(baseDays(qms, 6), 2);
  assert.equal(baseDays(qms, 175), 8);
  assert.equal(baseDays(qms, 176), 9);
  assert.equal(baseDays(qms, 10700), 22);
});

test("beyond the table ceiling the progression continues", () => {
  const qms = TABLES.ISO9001;
  assert.equal(baseDays(qms, 12900), 23);
  assert.equal(baseDays(qms, 12901), 24);
});

test("single site, single standard, no adjustments", () => {
  const d = computeAudit(input());
  assert.equal(d.initial, 9);
  assert.deepEqual(d.stages, {
    STAGE1: 2.5,
    STAGE2: 6.5,
    SURVEILLANCE: 3,
    RECERTIFICATION: 6,
  });
});

test("every step is labelled with the rule it came from", () => {
  const d = computeScheme(input({ shifts: { count: 3, identical: false } }), {
    scheme: "ISO9001",
  });
  assert.ok(d.steps.every((s) => s.rule.length > 0 && s.label.length > 0));
  assert.ok(d.steps.some((s) => s.rule.includes("IAF MD 5")));
});

test("reductions are capped at 30% and the cap is recorded", () => {
  const d = computeAudit(
    input({
      adjustments: [
        "MATURE_SYSTEM",
        "PRIOR_KNOWLEDGE",
        "REPETITIVE",
        "SIMPLE_TEMP_STAFF",
        "REMOTE_ICT",
      ],
    }),
  );
  assert.equal(d.initial, 6.5); // 9 x 0.70 = 6.3 -> 6.5
  assert.ok(d.warnings.some((w) => w.includes("capped")));
  assert.ok(d.perScheme[0].steps.some((s) => s.op === "cap"));
});

test("increases apply before reductions", () => {
  const d = computeAudit(input({ adjustments: ["LANGUAGES", "MATURE_SYSTEM"] }));
  // 9 x 1.20 = 10.8, x 0.90 = 9.72 -> 9.5
  assert.equal(d.initial, 9.5);
});

test("non-identical shifts add 10% each, capped at 30%", () => {
  const d = computeAudit(input({ shifts: { count: 5, identical: false } }));
  assert.equal(d.initial, 11.5); // 9 x 1.30 = 11.7 -> 11.5
});

test("identical shifts add nothing", () => {
  const d = computeAudit(input({ shifts: { count: 3, identical: true } }));
  assert.equal(d.initial, 9);
});

test("multi-site sample size follows the square-root rule", () => {
  assert.equal(sampleSize(4), 2);
  assert.equal(sampleSize(5), 3);
  assert.equal(sampleSize(9, "SURVEILLANCE"), 2);
  assert.equal(sampleSize(9, "RECERTIFICATION"), 3);
});

test("satellite sites add sampled time on top of the head office", () => {
  const d = computeAudit(
    input({
      sites: [
        site({ id: "hq", employees: 100 }),
        site({ id: "a", name: "A", employees: 20, isHeadOffice: false }),
        site({ id: "b", name: "B", employees: 20, isHeadOffice: false }),
        site({ id: "c", name: "C", employees: 20, isHeadOffice: false }),
      ],
    }),
  );
  // 160 employees -> 8 base; sample ceil(sqrt(3)) = 2 sites x (3 x 0.5) = 3
  assert.equal(d.initial, 11);
});

const estate = [
  site({ id: "hq", name: "HQ", employees: 100 }),
  site({ id: "a", name: "A", employees: 30, isHeadOffice: false }),
  site({ id: "b", name: "B", employees: 20, isHeadOffice: false }),
  site({ id: "c", name: "C", employees: 10, isHeadOffice: false }),
  site({ id: "t", name: "T", employees: 5, isHeadOffice: false, temporary: true }),
];

test("a single-site client is sampled as itself", () => {
  assert.deepEqual(siteSample([site({ employees: 40 })]).map((s) => s.id), ["s1"]);
});

test("the visit sample is the head office plus a sqrt sample of satellites", () => {
  // 3 permanent satellites -> ceil(sqrt(3)) = 2, largest first, temporary excluded.
  assert.deepEqual(siteSample(estate).map((s) => s.id), ["hq", "a", "b"]);
  // Surveillance samples fewer: ceil(0.6 * sqrt(3)) = 2 -> still 2 here, so check 9.
  assert.equal(siteSample(estate, "SURVEILLANCE").length, 3);
});

test("the sample rotates so unvisited sites come first", () => {
  const first = siteSample(estate).map((s) => s.id);
  const second = siteSample(estate, "STAGE2", first).map((s) => s.id);
  assert.deepEqual(second, ["hq", "c", "a"]);
  // Across two visits every permanent site has been covered.
  assert.deepEqual(
    [...new Set([...first, ...second])].sort(),
    ["a", "b", "c", "hq"],
  );
});

test("temporary sites are excluded from headcount and sampling", () => {
  const d = computeAudit(
    input({
      sites: [
        site({ id: "hq", employees: 180 }),
        site({ id: "t", name: "Site office", employees: 500, isHeadOffice: false, temporary: true }),
      ],
    }),
  );
  assert.equal(d.initial, 9);
});

test("ISO 22000 adds half a day per HACCP study beyond the first", () => {
  const d = computeAudit(
    input({ schemes: [{ scheme: "ISO22000", haccpStudies: 3 }] }),
  );
  assert.equal(d.initial, 5); // FSMS(180) = 4, + 2 extra studies x 0.5
});

test("IMS applies the integration reduction to the combined total", () => {
  const d = computeAudit(
    input({
      schemes: [{ scheme: "ISO9001" }, { scheme: "ISO14001" }],
      integrated: true,
      integrationPercent: 20,
    }),
  );
  assert.equal(d.perScheme.length, 2);
  assert.equal(d.initial, 14.5); // (9 + 9) x 0.80 = 14.4 -> 14.5
});

test("non-integrated multiple standards are simply summed", () => {
  const d = computeAudit(
    input({ schemes: [{ scheme: "ISO9001" }, { scheme: "ISO14001" }], integrated: false }),
  );
  assert.equal(d.initial, 18);
});

test("combined audit is never shorter than its largest single standard", () => {
  const d = computeAudit(
    input({
      schemes: [{ scheme: "ISO9001" }, { scheme: "ISO22000" }],
      integrated: true,
      integrationPercent: 60,
    }),
  );
  // (9 + 4) x 0.40 = 5.2, floored to the ISO 9001 figure of 9
  assert.equal(d.initial, 9);
  assert.ok(d.warnings.some((w) => w.includes("largest single standard")));
});

test("an override without a justification is refused", () => {
  const d = computeAudit(
    input({ overrides: [{ target: "TOTAL", value: 4, by: "A. Manager", justification: "  " }] }),
  );
  assert.equal(d.initial, 9);
  assert.ok(d.warnings.some((w) => w.includes("no justification")));
});

test("a justified override applies and stays visible in the derivation", () => {
  const d = computeAudit(
    input({
      overrides: [
        {
          target: "TOTAL",
          value: 7,
          by: "A. Manager",
          justification: "Client shares certified parent system; agreed with scheme committee.",
        },
      ],
    }),
  );
  assert.equal(d.initial, 7);
  const step = d.steps.find((s) => s.op === "override");
  assert.ok(step);
  assert.equal(step.from, 9);
  assert.equal(step.to, 7);
  assert.match(step.justification ?? "", /scheme committee/);
});

test("unverified duration tables raise a warning on every quote", () => {
  const d = computeAudit(input());
  assert.ok(d.warnings.some((w) => w.includes("not been verified")));
});

test("fee schedule multiplies each stage by its day rate", () => {
  const d = computeAudit(
    input({
      sites: [
        site({ id: "hq", employees: 100 }),
        site({ id: "a", name: "A", employees: 20, isHeadOffice: false }),
        site({ id: "b", name: "B", employees: 20, isHeadOffice: false }),
        site({ id: "c", name: "C", employees: 20, isHeadOffice: false }),
      ],
    }),
  );
  const f = computeFees(d, {
    currency: "USD",
    dayRate: 500,
    travelDaysPerVisit: 0,
    travelDayRate: 0,
    expensesPerVisit: 0,
    annualFee: 0,
    applicationFee: 0,
    certificateFee: 0,
  });
  assert.equal(d.stages.STAGE1, 3.5);
  assert.equal(d.stages.STAGE2, 7.5);
  assert.equal(f.total, 12750);
});

test("indexation raises later years only", () => {
  const d = computeAudit(input());
  const f = computeFees(d, {
    currency: "USD",
    dayRate: 100,
    travelDaysPerVisit: 0,
    travelDayRate: 0,
    expensesPerVisit: 0,
    annualFee: 0,
    applicationFee: 0,
    certificateFee: 0,
    annualIncreasePercent: 10,
  });
  assert.equal(f.years[0].total, 250); // year 1: 2.5 days x 100
  assert.equal(f.years[2].total, 330); // year 2: 3 days x 110
});

test("no standards in scope yields a zero derivation with a warning, not a crash", () => {
  const d = computeAudit(input({ schemes: [] }));
  assert.equal(d.initial, 0);
  assert.deepEqual(d.stages, { STAGE1: 0, STAGE2: 0, SURVEILLANCE: 0, RECERTIFICATION: 0 });
  assert.ok(d.warnings.some((w) => w.includes("at least one")));
});

test("the annual maintenance fee is charged once per year, three times per cycle", () => {
  const f = computeFees(computeAudit(input()), {
    currency: "USD",
    dayRate: 0,
    travelDaysPerVisit: 0,
    travelDayRate: 0,
    expensesPerVisit: 0,
    annualFee: 350,
    applicationFee: 0,
    certificateFee: 0,
  });
  // Years 1, 2 and 3 — year 3 holds both surveillance 2 and recertification
  // but must not pay the annual fee twice.
  assert.equal(f.total, 1050);
});

test("round05 rounds to the nearest half day", () => {
  assert.equal(round05(6.3), 6.5);
  assert.equal(round05(6.2), 6);
  assert.equal(round05(6.24), 6);
});

test("signing a table off clears the warning that would otherwise reach a proposal", () => {
  const unverified = computeAudit(input());
  assert.ok(unverified.warnings.some((w) => /not been verified/.test(w)));

  const signed = resolveTables([
    { scheme: "ISO9001", verifiedAt: new Date("2026-01-01"), controlledCopy: "iss.4", bandOverrides: "" },
  ]);
  assert.equal(computeAudit(input(), signed).warnings.length, 0);
});

test("an overridden band drives the duration, and the baseline is untouched", () => {
  const tables = resolveTables([
    {
      scheme: "ISO9001",
      verifiedAt: new Date("2026-01-01"),
      controlledCopy: "iss.4",
      bandOverrides: JSON.stringify([{ upTo: 9999, days: 42 }]),
    },
  ]);

  assert.equal(computeAudit(input(), tables).initial, 42);
  assert.equal(computeAudit(input()).initial !== 42, true);
});

test("effective personnel replaces the headcount in the table lookup when justified", () => {
  const d = computeAudit(
    input({
      sites: [site({ employees: 260 })],
      effectiveEmployees: { value: 175, justification: "234 FTE per payroll; 59 canteen staff outside scope." },
    }),
  );
  // QMS(260) = 9, QMS(175) = 8
  assert.equal(d.initial, 8);
  const base = d.perScheme[0].steps[0];
  assert.match(base.label, /175 effective personnel \(260 headcount\)/);
  assert.match(base.justification ?? "", /payroll/);
});

test("an unjustified effective headcount is ignored and warned about, once", () => {
  const d = computeAudit(
    input({
      schemes: [{ scheme: "ISO9001" }, { scheme: "ISO14001" }],
      sites: [site({ employees: 260 })],
      effectiveEmployees: { value: 10, justification: " " },
    }),
  );
  assert.equal(d.initial, 18);
  assert.equal(d.warnings.filter((w) => w.includes("Effective personnel")).length, 1);
});
