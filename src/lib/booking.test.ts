import { test } from "node:test";
import assert from "node:assert/strict";

import {
  describeWindows,
  isOffered,
  normaliseWindows,
  overlaps,
  parseWindows,
  slotsFor,
} from "./booking.ts";

/** A Thursday at 08:00 local, so every case sits well before the working day. */
const NOW = new Date(2026, 8, 3, 8, 0, 0);

const LINK = {
  durationMins: 30,
  availability: JSON.stringify([{ day: 4, from: "09:00", to: "11:00" }]),
  noticeHours: 0,
  horizonDays: 1,
};

test("a window is cut into whole slots and never overruns it", () => {
  const [today] = slotsFor(LINK, { now: NOW });
  assert.equal(today.slots.length, 4);
  assert.equal(today.slots[0].start.getHours(), 9);
  assert.equal(today.slots.at(-1)!.start.getHours(), 10);
  assert.equal(today.slots.at(-1)!.start.getMinutes(), 30);
});

test("a slot that would end after the window closes is not offered", () => {
  const [today] = slotsFor({ ...LINK, durationMins: 45 }, { now: NOW });
  assert.deepEqual(
    today.slots.map((s) => `${s.start.getHours()}:${s.start.getMinutes()}`),
    ["9:0", "9:45"],
  );
});

test("notice hours push the first slot out", () => {
  const [today] = slotsFor({ ...LINK, noticeHours: 2 }, { now: NOW });
  assert.equal(today.slots[0].start.getHours(), 10);
});

test("a booked meeting removes only the slots it actually covers", () => {
  const busy = [{ start: new Date(2026, 8, 3, 9, 30), durationMins: 30 }];
  const [today] = slotsFor(LINK, { now: NOW, busy });
  const times = today.slots.map((s) => s.start.getHours() * 60 + s.start.getMinutes());
  assert.deepEqual(times, [540, 600, 630]);
});

test("touching intervals do not count as a clash", () => {
  const a = { start: new Date(2026, 8, 3, 9, 0), durationMins: 30 };
  const b = { start: new Date(2026, 8, 3, 9, 30), durationMins: 30 };
  assert.equal(overlaps(a, b), false);
  assert.equal(overlaps(a, { ...b, start: new Date(2026, 8, 3, 9, 29) }), true);
});

/*
  The one that matters for security: the public action re-checks the posted
  time rather than trusting it, so a hand-crafted POST cannot book 03:00 or
  double-book a slot somebody else just took.
*/
test("a time outside the offer is refused", () => {
  assert.equal(isOffered(LINK, new Date(2026, 8, 3, 9, 0), { now: NOW }), true);
  assert.equal(isOffered(LINK, new Date(2026, 8, 3, 3, 0), { now: NOW }), false);
  assert.equal(isOffered(LINK, new Date(2026, 8, 3, 9, 15), { now: NOW }), false);
  assert.equal(
    isOffered(LINK, new Date(2026, 8, 3, 9, 0), {
      now: NOW,
      busy: [{ start: new Date(2026, 8, 3, 9, 0), durationMins: 30 }],
    }),
    false,
  );
});

test("the horizon bounds how far ahead a link offers", () => {
  assert.equal(slotsFor({ ...LINK, horizonDays: 14 }, { now: NOW }).length, 14);
  assert.equal(slotsFor({ ...LINK, horizonDays: 0 }, { now: NOW }).length, 1);
  assert.equal(slotsFor({ ...LINK, horizonDays: 9999 }, { now: NOW }).length, 120);
});

test("a malformed window is dropped rather than crashing the public page", () => {
  assert.deepEqual(parseWindows("not json"), []);
  assert.deepEqual(parseWindows('[{"day":9,"from":"09:00","to":"10:00"}]'), []);
  assert.deepEqual(parseWindows('[{"day":1,"from":"17:00","to":"09:00"}]'), []);
  assert.deepEqual(parseWindows('[{"day":1,"from":"9:00","to":"10:00"}]'), [
    { day: 1, from: "09:00", to: "10:00" },
  ]);
  assert.equal(slotsFor({ ...LINK, availability: "{}" }, { now: NOW })[0].slots.length, 0);
});

test("the weekly pattern reads as one line", () => {
  assert.equal(
    describeWindows(parseWindows(JSON.stringify([
      { day: 1, from: "09:00", to: "12:00" },
      { day: 1, from: "14:00", to: "17:00" },
      { day: 3, from: "09:00", to: "12:00" },
    ]))),
    "Mon 09:00–12:00, 14:00–17:00 · Wed 09:00–12:00",
  );
});

/*
  The editor and the database have to agree on what a window is. This is the
  regression: a hand-crafted POST with `day: 9` was being stored, survived every
  read because `parseWindows` dropped it, and quietly meant a link offered less
  than its editor showed.
*/
test("one validator guards both the form and the stored row", () => {
  const posted = [
    { day: 1, from: "09:00", to: "12:00" },
    { day: 9, from: "09:00", to: "10:00" },
    { day: 3, from: "18:00", to: "09:00" },
    { day: -1, from: "09:00", to: "10:00" },
  ];
  assert.deepEqual(normaliseWindows(posted), [{ day: 1, from: "09:00", to: "12:00" }]);
  assert.deepEqual(normaliseWindows("nonsense"), []);
  assert.deepEqual(parseWindows(JSON.stringify(posted)), normaliseWindows(posted));
});
