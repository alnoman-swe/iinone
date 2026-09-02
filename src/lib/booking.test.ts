import { test } from "node:test";
import assert from "node:assert/strict";

import {
  describeWindows,
  isOffered,
  normaliseWindows,
  openSlots,
  overlaps,
  parseWindows,
  slotsFor,
} from "./booking.ts";

/*
  Every case is pinned to a named zone and asserted against absolute instants,
  so the suite gives the same answer on any machine. Dhaka is UTC+6 with no
  daylight saving, which keeps the arithmetic in these cases readable; the DST
  behaviour is exercised separately at the foot of the file.
*/
const ZONE = "Asia/Dhaka";
/** Thursday 3 September 2026, 08:00 in Dhaka — before the working day. */
const NOW = new Date("2026-09-03T02:00:00.000Z");

const LINK = {
  durationMins: 30,
  availability: JSON.stringify([{ day: 4, from: "09:00", to: "11:00" }]),
  noticeHours: 0,
  horizonDays: 1,
  timeZone: ZONE,
};

/** The wall-clock time of a slot in the link's own zone. */
const wall = (s: { start: Date }) =>
  s.start.toLocaleTimeString("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

test("a window is cut into whole slots and never overruns it", () => {
  const [today] = slotsFor(LINK, { now: NOW });
  assert.deepEqual(today.slots.map(wall), ["09:00", "09:30", "10:00", "10:30"]);
  assert.equal(today.slots[0].start.toISOString(), "2026-09-03T03:00:00.000Z");
});

test("a slot that would end after the window closes is not offered", () => {
  const [today] = slotsFor({ ...LINK, durationMins: 45 }, { now: NOW });
  assert.deepEqual(today.slots.map(wall), ["09:00", "09:45"]);
});

test("notice hours push the first slot out", () => {
  const [today] = slotsFor({ ...LINK, noticeHours: 2 }, { now: NOW });
  assert.equal(wall(today.slots[0]), "10:00");
});

test("a booked meeting removes only the slots it actually covers", () => {
  const busy = [{ start: new Date("2026-09-03T03:30:00.000Z"), durationMins: 30 }];
  const [today] = slotsFor(LINK, { now: NOW, busy });
  assert.deepEqual(today.slots.map(wall), ["09:00", "10:00", "10:30"]);
});

test("touching intervals do not count as a clash", () => {
  const a = { start: new Date("2026-09-03T09:00:00.000Z"), durationMins: 30 };
  const b = { start: new Date("2026-09-03T09:30:00.000Z"), durationMins: 30 };
  assert.equal(overlaps(a, b), false);
  assert.equal(overlaps(a, { ...b, start: new Date("2026-09-03T09:29:00.000Z") }), true);
});

/*
  The one that matters for security: the public action re-checks the posted
  time rather than trusting it, so a hand-crafted POST cannot book 03:00 or
  double-book a slot somebody else just took.
*/
test("a time outside the offer is refused", () => {
  const nine = new Date("2026-09-03T03:00:00.000Z");
  assert.equal(isOffered(LINK, nine, { now: NOW }), true);
  assert.equal(isOffered(LINK, new Date("2026-09-02T21:00:00.000Z"), { now: NOW }), false);
  assert.equal(isOffered(LINK, new Date("2026-09-03T03:15:00.000Z"), { now: NOW }), false);
  assert.equal(
    isOffered(LINK, nine, { now: NOW, busy: [{ start: nine, durationMins: 30 }] }),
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

/*
  ============================================================================
  Timezones
  ============================================================================
  The reason any of this is zone-aware: office hours are civil times, and the
  server, the certification body and the person booking are routinely in three
  different places. These pin the behaviour that makes that safe.
*/

const DHAKA = { ...LINK, horizonDays: 8, availability: JSON.stringify([{ day: 1, from: "09:00", to: "10:00" }]) };

test("the same link offers the same instants whatever the server's zone", () => {
  // Monday 07 September, 09:00 in Dhaka, is 03:00Z — a fact about the link,
  // not about the machine that computed it.
  const [slot] = openSlots(DHAKA, { now: NOW });
  assert.equal(slot.start.toISOString(), "2026-09-07T03:00:00.000Z");
});

test("changing the link's zone moves every slot it offers", () => {
  const ny = { ...DHAKA, timeZone: "America/New_York" };
  assert.equal(openSlots(ny, { now: NOW })[0].start.toISOString(), "2026-09-07T13:00:00.000Z");

  const kathmandu = { ...DHAKA, timeZone: "Asia/Kathmandu" };
  assert.equal(
    openSlots(kathmandu, { now: NOW })[0].start.toISOString(),
    "2026-09-07T03:15:00.000Z",
    "a 45-minute offset must not be rounded",
  );
});

/*
  The bug this guards: walking the horizon by adding 24 hours puts every slot
  after a daylight-saving change an hour out, so a client turns up at 10:00 for
  a meeting the auditor has at 09:00. Both Mondays below must read 09:00 local.
*/
test("slots hold their wall-clock hour across a daylight-saving change", () => {
  // One 60-minute slot a week, so every instant below is the same office hour.
  const ny = {
    ...DHAKA,
    timeZone: "America/New_York",
    durationMins: 60,
    horizonDays: 21,
    availability: JSON.stringify([{ day: 1, from: "09:00", to: "10:00" }]),
  };
  // Clocks go back on Sunday 01 November 2026.
  const slots = openSlots(ny, { now: new Date("2026-10-26T00:00:00.000Z") });
  const mondays = slots.map((s) => s.start.toISOString());

  assert.ok(mondays.includes("2026-10-26T13:00:00.000Z"), "the Monday before, EDT");
  assert.ok(mondays.includes("2026-11-02T14:00:00.000Z"), "the Monday after, EST");
  for (const iso of mondays)
    assert.equal(
      new Date(iso).toLocaleTimeString("en-GB", {
        timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }),
      "09:00",
    );
});

test("an unset or unknown zone falls back rather than throwing", () => {
  const orphan = { ...DHAKA, timeZone: undefined };
  assert.equal(openSlots(orphan, { now: NOW })[0].start.toISOString(), "2026-09-07T09:00:00.000Z");
  assert.equal(
    openSlots({ ...DHAKA, timeZone: "Middle/Earth" }, { now: NOW })[0].start.toISOString(),
    "2026-09-07T09:00:00.000Z",
  );
});
