import { test } from "node:test";
import assert from "node:assert/strict";

import { diaryLabels, editValues } from "./diary.ts";

const now = new Date("2026-11-12T06:00:00Z"); // 12:00 in Dhaka, 06:00 in London

test("the day and time are the reader's zone, not the server's", () => {
  // 23:30 in Dhaka is still 17:30 UTC the same day — and 12:30 in New York.
  const at = new Date("2026-11-12T17:30:00Z");
  assert.deepEqual(
    { ...diaryLabels(at, now, "Asia/Dhaka", 60) },
    { dayKey: "2026-11-12", dayLabel: "Today", timeLabel: "23:30", endLabel: "00:30" },
  );
  assert.equal(diaryLabels(at, now, "America/New_York").timeLabel, "12:30");
});

test("just after midnight belongs to the next day in an eastern zone", () => {
  // 18:15 UTC on the 12th is 00:15 on the 13th in Dhaka: tomorrow, not today.
  const at = new Date("2026-11-12T18:15:00Z");
  const l = diaryLabels(at, now, "Asia/Dhaka");
  assert.equal(l.dayKey, "2026-11-13");
  assert.equal(l.dayLabel, "Tomorrow");
  assert.equal(l.timeLabel, "00:15");
  assert.equal(diaryLabels(at, now, "Europe/London").dayKey, "2026-11-12");
});

test("an end time across a daylight-saving change reads the new clock", () => {
  // London springs forward at 01:00 UTC on 29 Mar 2026: a 60-minute meeting from
  // 00:30 GMT ends at 01:30 UTC, which the clock on the wall reads as 02:30 BST.
  const at = new Date("2026-03-29T00:30:00Z");
  const l = diaryLabels(at, now, "Europe/London", 60);
  assert.equal(l.timeLabel, "00:30");
  assert.equal(l.endLabel, "02:30");
});

test("a half-hour zone keeps its half hour", () => {
  const at = new Date("2026-11-12T04:00:00Z");
  assert.equal(diaryLabels(at, now, "Asia/Kolkata").timeLabel, "09:30");
});

test("edit values round-trip what the form shows", () => {
  const at = new Date("2026-11-12T18:15:00Z");
  assert.deepEqual(editValues(at, "Asia/Dhaka"), { dateValue: "2026-11-13", timeValue: "00:15" });
});
