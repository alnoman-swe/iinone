import { test } from "node:test";
import assert from "node:assert/strict";

import {
  civilIn,
  dayKeyIn,
  instantOf,
  isValidZone,
  offsetMinutes,
  safeZone,
  timeIn,
  timeValueIn,
  zoneOptions,
} from "./timezone.ts";

/*
  Every assertion below is written against an absolute UTC instant, never
  against the machine's own clock. That is the point: the suite must give the
  same answer whether it runs on a laptop in Dhaka or a build box in UTC, and
  `npm test` is run under two different TZ settings to prove it.
*/

test("a wall-clock time in a zone resolves to one absolute instant", () => {
  // 09:00 in Dhaka (UTC+6, no DST) is 03:00Z.
  assert.equal(instantOf("Asia/Dhaka", 2026, 9, 7, 9 * 60).toISOString(), "2026-09-07T03:00:00.000Z");
  // The same wall time in Honolulu (UTC-10) is 19:00Z the day before.
  assert.equal(
    instantOf("Pacific/Honolulu", 2026, 9, 7, 9 * 60).toISOString(),
    "2026-09-07T19:00:00.000Z",
  );
  assert.equal(instantOf("UTC", 2026, 9, 7, 9 * 60).toISOString(), "2026-09-07T09:00:00.000Z");
});

/*
  The bug the two-pass correction exists for: computing an offset from the naive
  UTC reading of the numbers puts every slot in the week after a DST change an
  hour out. 09:00 New York is 13:00Z in summer and 14:00Z in winter.
*/
test("a wall-clock time survives a daylight-saving change", () => {
  assert.equal(
    instantOf("America/New_York", 2026, 10, 30, 9 * 60).toISOString(),
    "2026-10-30T13:00:00.000Z",
  );
  assert.equal(
    instantOf("America/New_York", 2026, 11, 6, 9 * 60).toISOString(),
    "2026-11-06T14:00:00.000Z",
  );
  // Southern hemisphere, where the clocks move the other way.
  assert.equal(
    instantOf("Australia/Sydney", 2026, 10, 10, 9 * 60).toISOString(),
    "2026-10-09T22:00:00.000Z",
  );
});

test("a half-hour zone is not rounded to the nearest hour", () => {
  assert.equal(
    instantOf("Asia/Kolkata", 2026, 9, 7, 9 * 60 + 30).toISOString(),
    "2026-09-07T04:00:00.000Z",
  );
  assert.equal(offsetMinutes("Asia/Kolkata", new Date("2026-09-07T00:00:00Z")), 330);
  assert.equal(offsetMinutes("Asia/Kathmandu", new Date("2026-09-07T00:00:00Z")), 345);
});

test("the civil reading of an instant is the zone's, not the machine's", () => {
  const at = new Date("2026-09-07T03:00:00.000Z");
  assert.deepEqual(civilIn("Asia/Dhaka", at), {
    year: 2026, month: 9, day: 7, hour: 9, minute: 0, second: 0, weekday: 1,
  });
  // The same instant is still Sunday evening in Los Angeles.
  const la = civilIn("America/Los_Angeles", at);
  assert.equal(la.day, 6);
  assert.equal(la.weekday, 0);
  assert.equal(la.hour, 20);
});

test("midnight is read as hour 0, never as hour 24", () => {
  assert.equal(timeValueIn("Asia/Dhaka", new Date("2026-09-06T18:00:00.000Z")), "00:00");
  assert.equal(timeIn("UTC", new Date("2026-09-07T00:00:00.000Z")), "00:00");
});

/* A meeting either side of midnight belongs to different days for two people. */
test("the day an instant belongs to depends on the zone reading it", () => {
  const at = new Date("2026-09-07T03:00:00.000Z");
  assert.equal(dayKeyIn("Asia/Dhaka", at), "2026-09-07");
  assert.equal(dayKeyIn("Pacific/Honolulu", at), "2026-09-06");
});

test("round-tripping an instant through a zone returns the same instant", () => {
  for (const zone of ["UTC", "Asia/Dhaka", "America/New_York", "Australia/Sydney", "Asia/Kathmandu"]) {
    for (const iso of ["2026-01-15T11:20:00.000Z", "2026-07-04T23:45:00.000Z", "2026-11-06T05:00:00.000Z"]) {
      const at = new Date(iso);
      const c = civilIn(zone, at);
      assert.equal(
        instantOf(zone, c.year, c.month, c.day, c.hour * 60 + c.minute).toISOString(),
        iso,
        `${zone} ${iso}`,
      );
    }
  }
});

test("an unknown zone falls back rather than throwing on a rendering path", () => {
  assert.equal(isValidZone("Asia/Dhaka"), true);
  assert.equal(isValidZone("Middle/Earth"), false);
  assert.equal(isValidZone(""), false);
  assert.equal(safeZone("Middle/Earth"), "UTC");
  assert.equal(safeZone("", "Asia/Dhaka"), "Asia/Dhaka");
  assert.equal(safeZone(null), "UTC");
  assert.equal(timeIn("Middle/Earth", new Date("2026-09-07T09:00:00.000Z")), "09:00");
});

test("the zone list is the platform's own, not a hand-kept shortlist", () => {
  const zones = zoneOptions();
  assert.ok(zones.length > 100, "expected the full tz database");
  for (const z of ["Asia/Dhaka", "America/New_York", "Africa/Lagos", "Pacific/Auckland"])
    assert.ok(zones.includes(z), `${z} missing`);
});

test("todayIn is the office's date, not the server's or UTC's", async () => {
  const { todayIn } = await import("./timezone.ts");
  // 05:30 in Dhaka on 13 Nov is still 12 Nov in UTC.
  const early = new Date("2026-11-12T23:30:00Z");
  assert.equal(todayIn("Asia/Dhaka", early).toISOString(), "2026-11-13T00:00:00.000Z");
  assert.equal(todayIn("UTC", early).toISOString(), "2026-11-12T00:00:00.000Z");
  assert.equal(todayIn("America/Los_Angeles", early).toISOString(), "2026-11-12T00:00:00.000Z");
});
