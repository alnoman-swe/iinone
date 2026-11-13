import { test } from "node:test";
import assert from "node:assert/strict";

import { addDays, addMonthsKey, diaryParams, fmtKey, isDayKey, layoutDay, monthGrid, weekStart } from "./calendar.ts";

test("day arithmetic crosses months, years and leap days", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(addMonthsKey("2026-01-31", 1), "2026-02-01");
  assert.equal(addMonthsKey("2026-01-15", -1), "2025-12-01");
});

test("weeks start on Monday", () => {
  assert.equal(weekStart("2026-11-12"), "2026-11-09"); // Thursday
  assert.equal(weekStart("2026-11-15"), "2026-11-09"); // Sunday
  assert.equal(weekStart("2026-11-09"), "2026-11-09");
});

test("month grid covers the whole month in whole weeks", () => {
  const nov = monthGrid("2026-11-12"); // 1 Nov 2026 is a Sunday
  assert.equal(nov.length, 6);
  assert.equal(nov[0][0], "2026-10-26");
  assert.equal(nov.at(-1)!.at(-1), "2026-12-06");
  assert.equal(monthGrid("2027-02-10").length, 4); // Feb 2027 starts on a Monday
});

test("overlapping events share the width; separate ones do not", () => {
  const out = layoutDay([
    { id: "a", start: 540, end: 600 },
    { id: "b", start: 570, end: 630 },
    { id: "c", start: 600, end: 660 }, // reuses a's column
    { id: "d", start: 720, end: 750 },
  ]);
  const by = Object.fromEntries(out.map((e) => [e.id, e]));
  assert.deepEqual([by.a.col, by.b.col, by.c.col], [0, 1, 0]);
  assert.deepEqual([by.a.cols, by.b.cols, by.c.cols], [2, 2, 2]);
  assert.deepEqual([by.d.col, by.d.cols], [0, 1]);
});

test("only real dates pass as a day key", () => {
  assert.equal(isDayKey("2026-11-12"), true);
  assert.equal(isDayKey("2028-02-29"), true);
  assert.equal(isDayKey("2026-02-30"), false);
  assert.equal(isDayKey("2026-1-2"), false);
  assert.equal(isDayKey("<script>"), false);
  assert.equal(isDayKey(undefined), false);
});

test("the diary reads its view and day from the URL, and ignores junk", () => {
  assert.deepEqual(diaryParams({ view: "month", date: "2026-11-12" }), { initialView: "MONTH", initialDate: "2026-11-12" });
  assert.deepEqual(diaryParams({ view: "year", date: "2026-13-01" }), { initialView: undefined, initialDate: undefined });
  assert.deepEqual(diaryParams({ view: ["week", "day"], date: ["2026-11-12"] }), { initialView: undefined, initialDate: undefined });
  assert.deepEqual(diaryParams({}), { initialView: undefined, initialDate: undefined });
});

test("day headings carry no runtime-specific punctuation", () => {
  assert.equal(fmtKey("2026-11-18", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), "Wednesday 18 November 2026");
  assert.equal(fmtKey("2026-11-18", { month: "long", year: "numeric" }), "November 2026");
  assert.equal(fmtKey("2026-11-18", { day: "numeric", month: "short", year: "numeric" }), "18 Nov 2026");
  assert.equal(fmtKey("2026-11-18", { weekday: "short" }), "Wed");
});
