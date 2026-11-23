import { test } from "node:test";
import assert from "node:assert/strict";

import { accruals, amountOf, totalsByCurrency, type Rates } from "./payouts.ts";

const at = new Date("2026-11-01T00:00:00Z");
const rates = new Map<string, Rates>([
  ["kamal", { auditDayRate: 300, reviewFee: 0, commissionPercent: 0 }],
  ["nadia", { auditDayRate: 250, reviewFee: 0, commissionPercent: 0 }],
  ["tanvir", { auditDayRate: 0, reviewFee: 80, commissionPercent: 0 }],
  ["sara", { auditDayRate: 0, reviewFee: 0, commissionPercent: 5 }],
]);
const visit = {
  id: "v1",
  cycleId: "c1",
  label: "Stage 2 · Meghna",
  completedAt: at,
  days: 4,
  team: [
    { userId: "kamal", role: "TEAM_LEADER" },
    { userId: "nadia", role: "AUDITOR" },
    { userId: "obs", role: "OBSERVER" },
  ],
};
const run = (taken = new Set<string>()) =>
  accruals({
    visits: [visit],
    reviews: [
      { id: "r1", cycleId: "c1", label: "Technical review", type: "TECHNICAL", reviewerId: "tanvir", completedAt: at },
      { id: "r2", cycleId: "c1", label: "Application review", type: "APPLICATION", reviewerId: "tanvir", completedAt: at },
    ],
    receipts: [
      { id: "p1", cycleId: "c1", label: "INV-1", amount: 2000, currency: "BDT", method: "BANK_TRANSFER", receivedAt: at, ownerId: "sara" },
      { id: "p2", cycleId: "c1", label: "INV-1", amount: 500, currency: "BDT", method: "OFFSET", receivedAt: at, ownerId: "sara" },
    ],
    rates,
    baseCurrency: "USD",
    taken,
  });

test("team days split evenly among paid roles; observers earn nothing", () => {
  const audit = run().filter((l) => l.kind === "AUDIT");
  assert.deepEqual(audit.map((l) => [l.userId, l.qty, amountOf(l)]), [
    ["kamal", 2, 600],
    ["nadia", 2, 500],
  ]);
});

test("only technical reviews and decisions earn a review fee", () => {
  const reviews = run().filter((l) => l.kind === "REVIEW");
  assert.equal(reviews.length, 1);
  assert.equal(amountOf(reviews[0]), 80);
});

test("commission is on cash received in the invoice currency, never on an offset", () => {
  const c = run().filter((l) => l.kind === "COMMISSION");
  assert.equal(c.length, 1);
  assert.equal(amountOf(c[0]), 100);
  assert.equal(c[0].currency, "BDT");
});

test("running twice raises nothing new", () => {
  const taken = new Set<string>();
  assert.equal(run(taken).length, 4);
  assert.equal(run(taken).length, 0);
});

test("a person with no rate earns no line", () => {
  const out = accruals({ visits: [{ ...visit, team: [{ userId: "nobody", role: "AUDITOR" }] }], reviews: [], receipts: [], rates, baseCurrency: "USD", taken: new Set() });
  assert.deepEqual(out, []);
});

test("totals never mix currencies", () => {
  assert.deepEqual(totalsByCurrency([{ qty: 2, rate: 300, currency: "USD" }, { qty: 2000, rate: 0.05, currency: "BDT" }, { qty: 1, rate: -50, currency: "USD" }]), [
    { currency: "USD", amount: 550 },
    { currency: "BDT", amount: 100 },
  ]);
});
