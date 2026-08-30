import { test } from "node:test";
import assert from "node:assert/strict";

import { addMonths, expiryOf, programme, nextDue } from "./schedule.ts";

const iso = (d: Date) => d.toISOString().slice(0, 10);

test("addMonths clamps to the end of a shorter month", () => {
  assert.equal(iso(addMonths(new Date("2025-01-31T00:00:00Z"), 1)), "2025-02-28");
  assert.equal(iso(addMonths(new Date("2024-01-31T00:00:00Z"), 1)), "2024-02-29");
  assert.equal(iso(addMonths(new Date("2025-03-15T00:00:00Z"), 12)), "2026-03-15");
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
  const item = nextDue(new Date("2024-01-15T00:00:00Z"), { now: new Date("2025-06-01T00:00:00Z") });
  assert.equal(item!.label, "Surveillance audit 1");
  assert.equal(item!.status, "OVERDUE");
});

test("nextDue on an uncertified cycle is null", () => {
  assert.equal(nextDue(null), null);
});
