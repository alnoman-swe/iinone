import { test } from "node:test";
import assert from "node:assert/strict";

import { byDay, describe, isUnread, unreadCount, type Entry } from "./activity.ts";

const NOW = new Date("2026-09-02T12:00:00Z");
const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000);

const entry = (o: Partial<Entry> = {}): Entry => ({
  id: "e1",
  at: hoursAgo(1),
  action: "State changed",
  fromState: "",
  toState: "",
  detail: "",
  actorId: "u2",
  actorName: "Priya",
  cycleId: "c1",
  cycleReference: "GRS-0001",
  clientName: "Acme Foods",
  ...o,
});

test("your own actions are never unread", () => {
  const mine = entry({ actorId: "u1" });
  assert.equal(isUnread(mine, null, "u1"), false);
  assert.equal(isUnread(mine, hoursAgo(48), "u1"), false);
});

test("anything after the last look is unread", () => {
  assert.equal(isUnread(entry({ at: hoursAgo(1) }), hoursAgo(2), "u1"), true);
  assert.equal(isUnread(entry({ at: hoursAgo(3) }), hoursAgo(2), "u1"), false);
});

test("a user who has never looked sees everything they did not cause", () => {
  const rows = [entry({ id: "a" }), entry({ id: "b", actorId: "u1" }), entry({ id: "c" })];
  assert.equal(unreadCount(rows, null, "u1"), 2);
});

test("an entry exactly on the seen timestamp has already been seen", () => {
  const at = hoursAgo(2);
  assert.equal(isUnread(entry({ at }), at, "u1"), false);
});

test("nothing is unread once the feed has just been read", () => {
  const rows = [entry({ at: hoursAgo(5) }), entry({ at: hoursAgo(9) })];
  assert.equal(unreadCount(rows, NOW, "u1"), 0);
});

test("a state change reads as an arrow, everything else as itself", () => {
  assert.equal(
    describe(entry({ action: "Transition", fromState: "Stage 2", toState: "Technical review" })),
    "Transition · Stage 2 → Technical review",
  );
  assert.equal(describe(entry({ action: "Site added" })), "Site added");
});

test("the feed groups into days, newest first, and names the recent ones", () => {
  const days = byDay(
    [
      entry({ id: "old", at: new Date("2026-08-20T09:00:00Z") }),
      entry({ id: "today", at: hoursAgo(2) }),
      entry({ id: "yesterday", at: new Date("2026-09-01T09:00:00Z") }),
      entry({ id: "today-earlier", at: hoursAgo(6) }),
    ],
    NOW,
    "UTC",
  );

  assert.deepEqual(
    days.map((d) => d.label),
    ["Today", "Yesterday", "20 Aug 2026"],
  );
  assert.deepEqual(days[0].entries.map((e) => e.id), ["today", "today-earlier"]);
});

test("grouping does not mutate the list it was given", () => {
  const rows = [entry({ id: "a", at: hoursAgo(9) }), entry({ id: "b", at: hoursAgo(1) })];
  byDay(rows, NOW, "UTC");
  assert.deepEqual(rows.map((r) => r.id), ["a", "b"]);
});

test("days are cut at the reader's midnight, not the server's or UTC's", () => {
  // 20:00 UTC on 1 Sep is 02:00 on 2 Sep in Dhaka (UTC+6): today for a Dhaka reader.
  const late = entry({ id: "late", at: new Date("2026-09-01T20:00:00Z") });
  const early = entry({ id: "early", at: new Date("2026-09-01T17:00:00Z") });
  const dhaka = byDay([late, early], NOW, "Asia/Dhaka");
  assert.deepEqual(dhaka.map((d) => [d.label, d.entries.map((e) => e.id)]), [
    ["Today", ["late"]],
    ["Yesterday", ["early"]],
  ]);
  // Same rows for a Los Angeles reader: both on 1 Sep, which is yesterday there.
  const la = byDay([late, early], NOW, "America/Los_Angeles");
  assert.deepEqual(la.map((d) => d.label), ["Yesterday"]);
  // An older day is labelled with the reader's date.
  const old = byDay([entry({ at: new Date("2026-08-19T19:00:00Z") })], NOW, "Pacific/Auckland");
  assert.deepEqual(old.map((d) => d.label), ["20 Aug 2026"]);
});
