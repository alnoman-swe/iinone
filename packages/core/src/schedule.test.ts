import { test } from "node:test";
import assert from "node:assert/strict";

import { addMonths, expiryOf, programme, nextDue, programmeOf, renewedExpiry } from "./schedule.ts";

const iso = (d: Date) => d.toISOString().slice(0, 10);

test("addMonths clamps to the end of a shorter month", () => {
  assert.equal(iso(addMonths(new Date("2025-01-31T00:00:00Z"), 1)), "2025-02-28");
  assert.equal(iso(addMonths(new Date("2024-01-31T00:00:00Z"), 1)), "2024-02-29");
  assert.equal(iso(addMonths(new Date("2025-03-15T00:00:00Z"), 12)), "2026-03-15");
});

test("addMonths keeps a UTC-midnight date on its day whatever the server zone", () => {
  // Run under TZ=America/Los_Angeles this crosses the March DST change; the
  // local-time version returned 2026-03-14T23:00 PDT and slipped a day in UTC.
  assert.equal(addMonths(new Date("2026-01-15T00:00:00Z"), 2).toISOString(), "2026-03-15T00:00:00.000Z");
  assert.equal(addMonths(new Date("2026-03-01T00:00:00Z"), 8).toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(addMonths(new Date("2026-01-31T00:00:00Z"), 1).toISOString(), "2026-02-28T00:00:00.000Z");
  assert.equal(expiryOf(new Date("2026-11-01T00:00:00Z")).toISOString(), "2029-11-01T00:00:00.000Z");
});

test("a certificate runs three years from the decision", () => {
  assert.equal(iso(expiryOf(new Date("2025-06-01T00:00:00Z"))), "2028-06-01");
});

test("surveillance is anchored to the Stage 2 audit, not the decision", () => {
  const p = programme(new Date("2025-06-01T00:00:00Z"), {
    anchor: new Date("2025-04-10T00:00:00Z"),
    now: new Date("2025-06-02T00:00:00Z"),
  });
  assert.equal(iso(p[0].dueDate), "2026-04-10");
  assert.equal(iso(p[1].dueDate), "2027-04-10");
});

test("recertification is due three months before expiry", () => {
  const p = programme(new Date("2025-06-01T00:00:00Z"), { now: new Date("2025-06-02T00:00:00Z") });
  const recert = p.find((i) => i.type === "RECERTIFICATION");
  assert.equal(iso(recert!.dueDate), "2028-03-01");
  assert.equal(iso(p.find((i) => i.type === "EXPIRY")!.dueDate), "2028-06-01");
});

test("a passed surveillance date reads as overdue", () => {
  const p = programme(new Date("2024-01-15T00:00:00Z"), { now: new Date("2025-06-01T00:00:00Z") });
  assert.equal(p[0].status, "OVERDUE");
  assert.ok(p[0].daysRemaining < 0);
});

test("a surveillance inside 60 days reads as due soon", () => {
  const p = programme(new Date("2024-07-01T00:00:00Z"), { now: new Date("2025-06-01T00:00:00Z") });
  assert.equal(p[0].status, "DUE_SOON");
});

test("completed surveillances drop out of the programme", () => {
  const p = programme(new Date("2024-01-15T00:00:00Z"), {
    completed: [new Date("2025-01-10T00:00:00Z")],
    now: new Date("2025-06-01T00:00:00Z"),
  });
  assert.equal(p.filter((i) => i.type === "SURVEILLANCE").length, 1);
  assert.equal(p[0].label, "Surveillance audit 2");
});

test("nextDue surfaces the first item needing attention", () => {
  const item = nextDue({ decisionDate: new Date("2024-01-15T00:00:00Z"), auditEvents: [] }, new Date("2025-06-01T00:00:00Z"));
  assert.equal(item!.label, "Surveillance audit 1");
  assert.equal(item!.status, "OVERDUE");
});

test("nextDue on an uncertified cycle is null", () => {
  assert.equal(nextDue({ decisionDate: null, auditEvents: [] }), null);
});

const d = (s: string) => new Date(`${s}T00:00:00Z`);

test("a recertified cycle runs a fresh period from its recertification audit", () => {
  // First period: Stage 2 2022-01, decided 2022-02, surveillances 2023 and 2024.
  // Recertification audit ends 2024-11, decided 2024-12 with expiry continued to 2028-02.
  const cycle = {
    decisionDate: d("2024-12-01"),
    expiryDate: d("2028-02-01"),
    auditEvents: [
      { type: "STAGE2", actualEnd: d("2022-01-20") },
      { type: "SURVEILLANCE", actualEnd: d("2023-01-10") },
      { type: "SURVEILLANCE", actualEnd: d("2024-01-10") },
      { type: "RECERTIFICATION", actualEnd: d("2024-11-15") },
    ],
  };
  const p = programmeOf(cycle, d("2025-01-01"));
  const surv = p.filter((i) => i.type === "SURVEILLANCE");
  assert.equal(surv.length, 2, "the old period's surveillances do not count against the new one");
  assert.deepEqual(surv[0].dueDate, d("2025-11-15"));
  assert.equal(surv[0].status, "SCHEDULED");
  assert.deepEqual(p.find((i) => i.type === "EXPIRY")!.dueDate, d("2028-02-01"));
  assert.deepEqual(p.find((i) => i.type === "RECERTIFICATION")!.dueDate, d("2027-11-01"));

  // One surveillance done in the new period: only the second remains.
  const later = programmeOf({ ...cycle, auditEvents: [...cycle.auditEvents, { type: "SURVEILLANCE", actualEnd: d("2025-10-01") }] }, d("2025-12-01"));
  assert.equal(later.filter((i) => i.type === "SURVEILLANCE").length, 1);
});

test("a recertification audit not yet decided does not open a new period", () => {
  const p = programmeOf(
    {
      decisionDate: d("2022-02-01"),
      auditEvents: [
        { type: "STAGE2", actualEnd: d("2022-01-20") },
        { type: "RECERTIFICATION", actualEnd: d("2024-11-15") },
      ],
    },
    d("2024-12-01"),
  );
  assert.deepEqual(p.find((i) => i.type === "SURVEILLANCE")!.dueDate, d("2023-01-20"));
});

test("recertification, early or restored after a lapse, continues the prior cycle", () => {
  assert.deepEqual(renewedExpiry(d("2025-02-01"), d("2024-12-01")), d("2028-02-01"));
  // Restored after a lapse (§9.6.3.2.5): still the prior cycle's dates, not the decision's.
  assert.deepEqual(renewedExpiry(d("2025-02-01"), d("2025-03-15")), d("2028-02-01"));
  assert.deepEqual(renewedExpiry(null, d("2025-03-01")), d("2028-03-01"));
});
