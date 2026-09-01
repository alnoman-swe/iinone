import test from "node:test";
import assert from "node:assert/strict";

import { dueSteps, nextStep, STEPS } from "./dunning.ts";
import type { InvoiceStatus } from "./invoice.ts";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const due = d("2026-02-01");
const inv = { dueDate: due };
const at = (days: number) => new Date(due.getTime() + days * 86_400_000);

const keys = (status: InvoiceStatus, sent: string[], now: Date) =>
  dueSteps(inv, status, sent, now).map((s) => s.key);

test("nothing is due before the first courtesy notice", () => {
  assert.deepEqual(keys("ISSUED", [], at(-10)), []);
});

test("steps accumulate as their moment passes", () => {
  assert.deepEqual(keys("ISSUED", [], at(-7)), ["BEFORE_7"]);
  assert.deepEqual(keys("ISSUED", [], at(0)), ["BEFORE_7", "ON_DUE"]);
  assert.deepEqual(keys("OVERDUE", [], at(7)), ["BEFORE_7", "ON_DUE", "AFTER_7"]);
  assert.deepEqual(keys("OVERDUE", [], at(90)), STEPS.map((s) => s.key));
});

test("a step already sent is never offered again", () => {
  assert.deepEqual(keys("OVERDUE", ["BEFORE_7", "ON_DUE"], at(7)), ["AFTER_7"]);
});

test("a paid invoice ends the chase without anything being cancelled", () => {
  assert.deepEqual(keys("PAID", [], at(90)), []);
});

test("drafts and voids are never chased", () => {
  assert.deepEqual(keys("DRAFT", [], at(90)), []);
  assert.deepEqual(keys("VOID", [], at(90)), []);
});

test("a part-paid invoice is still chased for the remainder", () => {
  assert.deepEqual(keys("PART_PAID", [], at(7)), ["BEFORE_7", "ON_DUE", "AFTER_7"]);
});

test("an invoice with no due date is never chased", () => {
  assert.deepEqual(dueSteps({ dueDate: null }, "ISSUED", [], at(90)), []);
});

test("nextStep sends one final notice, not a backlog of four", () => {
  // The behaviour that stops a neglected invoice triggering a burst of emails
  // the first time anyone runs the sweep.
  const step = nextStep(inv, "OVERDUE", [], at(90));
  assert.equal(step?.key, "AFTER_60");
  assert.equal(step?.tone, "final");
});

test("nextStep returns null when nothing is outstanding", () => {
  assert.equal(nextStep(inv, "OVERDUE", STEPS.map((s) => s.key), at(90)), null);
  assert.equal(nextStep(inv, "ISSUED", [], at(-30)), null);
});

test("every step key is unique — they are database keys", () => {
  assert.equal(new Set(STEPS.map((s) => s.key)).size, STEPS.length);
});

test("subjects carry the placeholders the renderer substitutes", () => {
  for (const s of STEPS) assert.match(s.subject, /\{number\}/);
});
