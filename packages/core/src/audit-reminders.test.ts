import { test } from "node:test";
import assert from "node:assert/strict";

import { daySpan, dueNotice, whatsComing, type Visit } from "./audit-reminders.ts";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
/** Sweeps run at midday: `addMonths` keeps local clock time, so DST moves a notice by an hour. */
const noon = (s: string) => new Date(`${s}T12:00:00Z`);
const visit = (v: Partial<Visit>): Visit => ({
  id: "v",
  type: "SURVEILLANCE",
  status: "PLANNED",
  mandays: 0,
  plannedStart: null,
  plannedEnd: null,
  actualEnd: null,
  ...v,
});

// Certified 1 Jun 2025 after a Stage 2 ending 10 Apr 2025: surveillance 1 is due 10 Apr 2026.
const certified = {
  decisionDate: d("2025-06-01"),
  auditEvents: [visit({ id: "s2", type: "STAGE2", status: "COMPLETE", actualEnd: d("2025-04-10") })],
};

test("the programme comes out soonest first, with stable keys", () => {
  const items = whatsComing(certified, d("2025-07-01"));
  assert.deepEqual(
    items.map((i) => i.key),
    ["SURVEILLANCE_1@2026-04-10", "SURVEILLANCE_2@2027-04-10", "RECERTIFICATION@2028-03-01", "EXPIRY@2028-06-01"],
  );
});

test("a booked visit pairs with its programme item instead of appearing twice", () => {
  const booked = visit({ id: "b", plannedStart: d("2026-03-02") });
  const items = whatsComing({ ...certified, auditEvents: [...certified.auditEvents, booked] }, d("2025-07-01"));
  assert.equal(items[0].visit?.id, "b");
  assert.equal(items.filter((i) => i.visit?.id === "b").length, 1);
});

test("before certification, booked visits still show", () => {
  const items = whatsComing(
    { decisionDate: null, auditEvents: [visit({ id: "x", type: "STAGE1", plannedStart: d("2025-05-01") })] },
    d("2025-04-01"),
  );
  assert.deepEqual(items.map((i) => [i.label, i.status]), [["Stage 1 audit", "BOOKED"]]);
});

test("notices fire at six months, three, one and one week — each once", () => {
  const at = (now: string, sent: string[] = []) =>
    dueNotice(whatsComing(certified, noon(now)), sent, noon(now))?.key ?? null;

  assert.equal(at("2025-10-09"), null);
  assert.equal(at("2025-10-10"), "SURVEILLANCE_1@2026-04-10:M6");
  assert.equal(at("2025-10-11", ["SURVEILLANCE_1@2026-04-10:M6"]), null);
  assert.equal(at("2026-01-10", ["SURVEILLANCE_1@2026-04-10:M6"]), "SURVEILLANCE_1@2026-04-10:M3");
  assert.equal(at("2026-04-03", ["SURVEILLANCE_1@2026-04-10:M6"]), "SURVEILLANCE_1@2026-04-10:W1");
});

test("a sweep that missed months sends the latest notice, never walking back", () => {
  const key = dueNotice(whatsComing(certified, noon("2026-03-20")), [], noon("2026-03-20"))?.key;
  assert.equal(key, "SURVEILLANCE_1@2026-04-10:M1");
  // With the one-week notice gone, nothing earlier is resent.
  assert.equal(dueNotice(whatsComing(certified, noon("2026-04-05")), ["SURVEILLANCE_1@2026-04-10:W1"], noon("2026-04-05")), null);
});

test("nothing is sent for an audit already past its due date", () => {
  assert.equal(dueNotice(whatsComing(certified, d("2026-04-11")), [], d("2026-04-11"))?.item.type, undefined);
});

test("audit days need not be consecutive: five days across ten", () => {
  const span = daySpan([
    { date: d("2026-03-10"), days: 1 },
    { date: d("2026-03-02"), days: 1 },
    { date: d("2026-03-03"), days: 1 },
    { date: d("2026-03-06"), days: 1.5 },
    { date: d("2026-03-11"), days: 0.5 },
  ])!;
  assert.equal(span.total, 5);
  assert.equal(span.calendarDays, 10);
  assert.equal(span.first.toISOString().slice(0, 10), "2026-03-02");
  assert.equal(span.last.toISOString().slice(0, 10), "2026-03-11");
  assert.equal(daySpan([]), null);
});
