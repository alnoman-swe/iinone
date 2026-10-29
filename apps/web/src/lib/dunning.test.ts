import test from "node:test";
import assert from "node:assert/strict";

import { STEPS, dueSteps, nextStep, stepsFrom } from "./dunning.ts";
import type { InvoiceStatus } from "@iinone/core/invoice";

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

test("the sequence never runs backwards", () => {
  // A long-neglected invoice fires its final notice, and then stops. Without
  // the supersession rule the next sweep would find AFTER_30 unsent and chase
  // again, so the client would read a final notice followed by a gentler one.
  const sent: string[] = [];
  for (let sweep = 0; sweep < 5; sweep += 1) {
    const step = nextStep(inv, "OVERDUE", sent, at(90));
    if (step) sent.push(step.key);
  }
  assert.deepEqual(sent, ["AFTER_60"], "one notice total, not one per sweep");
});

test("a normally progressing invoice still gets every step in turn", () => {
  const sent: string[] = [];
  for (const day of [-7, 0, 7, 30, 60]) {
    const step = nextStep(inv, "OVERDUE", sent, at(day));
    if (step) sent.push(step.key);
  }
  assert.deepEqual(sent, ["BEFORE_7", "ON_DUE", "AFTER_7", "AFTER_30", "AFTER_60"]);
});

test("a step already superseded is not resent even if it was skipped", () => {
  assert.equal(nextStep(inv, "OVERDUE", ["AFTER_30"], at(35)), null);
  assert.equal(nextStep(inv, "OVERDUE", ["AFTER_30"], at(60))?.key, "AFTER_60");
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

test("configured offsets change the timing but never the keys", () => {
  const steps = stepsFrom(JSON.stringify([-14, 0, 3, 21, 45]));
  assert.deepEqual(steps.map((s) => s.key), STEPS.map((s) => s.key));
  assert.deepEqual(steps.map((s) => s.offsetDays), [-14, 0, 3, 21, 45]);
});

test("a malformed or out-of-order offset list leaves the chase running on defaults", () => {
  for (const bad of ["", "{", "[1,2]", '["a",1,2,3,4]', "[0,-7,7,30,60]"]) {
    assert.deepEqual(stepsFrom(bad), STEPS, bad);
  }
});
