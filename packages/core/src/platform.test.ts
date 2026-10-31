import { test } from "node:test";
import assert from "node:assert/strict";

import { bucket, isSuperAdmin, trend } from "./platform.ts";

test("operators come from the allowlist, case and spacing ignored", () => {
  assert.equal(isSuperAdmin("Ops@Iinone.example", " ops@iinone.example , b@x.example"), true);
  assert.equal(isSuperAdmin("a@x.example", "ops@iinone.example"), false);
  assert.equal(isSuperAdmin("a@x.example", ""), false);
  assert.equal(isSuperAdmin("", ","), false);
});

test("daily buckets end on today, keep empty days and drop out-of-range points", () => {
  const now = new Date("2026-10-30T15:00:00Z");
  const b = bucket(
    [
      { at: new Date("2026-10-30T01:00:00Z") },
      { at: new Date("2026-10-30T23:59:00Z") },
      { at: new Date("2026-10-28T12:00:00Z"), value: 5 },
      { at: new Date("2026-10-01T12:00:00Z") },
    ],
    "day",
    3,
    now,
  );
  assert.deepEqual(
    b.map((x) => [x.at.toISOString().slice(0, 10), x.value]),
    [
      ["2026-10-28", 5],
      ["2026-10-29", 0],
      ["2026-10-30", 2],
    ],
  );
});

test("monthly buckets cross a year boundary", () => {
  const b = bucket([{ at: new Date("2025-12-31T10:00:00Z") }], "month", 3, new Date("2026-02-10T00:00:00Z"));
  assert.deepEqual(
    b.map((x) => [x.at.toISOString().slice(0, 7), x.value]),
    [
      ["2025-12", 1],
      ["2026-01", 0],
      ["2026-02", 0],
    ],
  );
});

test("trend compares the later half with the earlier", () => {
  const s = (xs: number[]) => xs.map((value, i) => ({ at: new Date(i), value }));
  assert.equal(trend(s([1, 1, 2, 2])), 100);
  assert.equal(trend(s([4, 0, 1, 1])), -50);
  assert.equal(trend(s([0, 0, 3, 3])), null);
});
