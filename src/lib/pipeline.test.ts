import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ageInDays,
  board,
  staleReason,
  summarise,
  visibleOnBoard,
  weightedValue,
  type BoardLead,
  type BoardStage,
} from "./pipeline.ts";

const NOW = new Date("2026-08-30T00:00:00Z");
const days = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const stage = (o: Partial<BoardStage> = {}): BoardStage => ({
  id: "s1",
  name: "Qualified",
  order: 1,
  probability: 50,
  pen: "blue",
  kind: "OPEN",
  mapsToState: "",
  wipLimit: 0,
  staleAfter: 0,
  ...o,
});

const lead = (o: Partial<BoardLead> = {}): BoardLead => ({
  id: "l1",
  stageId: "s1",
  stageEnteredAt: days(1),
  estimatedValue: 10_000,
  nextActionAt: null,
  ...o,
});

test("age is measured in whole days", () => {
  assert.equal(ageInDays(days(5), NOW), 5);
  assert.equal(ageInDays(null, NOW), 0);
});

test("weighted value discounts by the stage probability", () => {
  assert.equal(weightedValue(lead({ estimatedValue: 20_000 }), stage({ probability: 45 })), 9000);
  assert.equal(weightedValue(lead(), stage({ probability: 0 })), 0);
  assert.equal(weightedValue(lead(), stage({ probability: 100 })), 10_000);
});

test("a lead sitting past its column limit is stale", () => {
  const s = stage({ staleAfter: 14 });
  assert.equal(staleReason(lead({ stageEnteredAt: days(10) }), s, NOW), null);
  assert.match(staleReason(lead({ stageEnteredAt: days(20) }), s, NOW) ?? "", /20 days in this column/);
});

test("a column with no limit never goes stale on age alone", () => {
  assert.equal(staleReason(lead({ stageEnteredAt: days(400) }), stage(), NOW), null);
});

test("an overdue next action is stale regardless of column age", () => {
  const l = lead({ stageEnteredAt: days(1), nextActionAt: days(3) });
  assert.match(staleReason(l, stage(), NOW) ?? "", /3 days overdue/);
});

test("a future next action is not stale", () => {
  const l = lead({ nextActionAt: new Date(NOW.getTime() + 5 * 86_400_000) });
  assert.equal(staleReason(l, stage(), NOW), null);
});

test("closed columns are never flagged stale", () => {
  const l = lead({ stageEnteredAt: days(400), nextActionAt: days(90) });
  assert.equal(staleReason(l, stage({ kind: "WON", staleAfter: 7 }), NOW), null);
  assert.equal(staleReason(l, stage({ kind: "LOST", staleAfter: 7 }), NOW), null);
});

test("a column summarises only its own cards", () => {
  const s = stage({ id: "a" });
  const summary = summarise(s, [
    lead({ id: "1", stageId: "a", estimatedValue: 10_000 }),
    lead({ id: "2", stageId: "a", estimatedValue: 30_000 }),
    lead({ id: "3", stageId: "b", estimatedValue: 99_000 }),
  ]);
  assert.equal(summary.count, 2);
  assert.equal(summary.value, 40_000);
  assert.equal(summary.weighted, 20_000);
});

test("a column over its WIP limit says so", () => {
  const s = stage({ id: "a", wipLimit: 2 });
  const two = summarise(s, [lead({ id: "1" , stageId: "a" }), lead({ id: "2", stageId: "a" })]);
  assert.equal(two.overLimit, false);

  const three = summarise(s, [
    lead({ id: "1", stageId: "a" }),
    lead({ id: "2", stageId: "a" }),
    lead({ id: "3", stageId: "a" }),
  ]);
  assert.equal(three.overLimit, true);
});

test("the forecast counts open pipeline only, never won revenue", () => {
  const stages = [
    stage({ id: "open", order: 1, probability: 50, kind: "OPEN" }),
    stage({ id: "won", order: 2, probability: 100, kind: "WON" }),
  ];
  const leads = [
    lead({ id: "1", stageId: "open", estimatedValue: 20_000 }),
    lead({ id: "2", stageId: "won", estimatedValue: 50_000 }),
  ];
  const b = board(stages, leads, NOW);

  assert.equal(b.openValue, 20_000);
  assert.equal(b.forecast, 10_000);
  assert.equal(b.openCount, 1);
  assert.equal(b.wonValue, 50_000);
  assert.equal(b.wonCount, 1);
});

test("columns come back in the order the user set, not insertion order", () => {
  const stages = [stage({ id: "c", order: 3 }), stage({ id: "a", order: 1 }), stage({ id: "b", order: 2 })];
  assert.deepEqual(
    board(stages, [], NOW).columns.map((c) => c.stage.id),
    ["a", "b", "c"],
  );
});

test("open cards stay on the board forever, closed ones age off", () => {
  assert.equal(visibleOnBoard(lead({ stageEnteredAt: days(900) }), stage(), NOW), true);
  assert.equal(visibleOnBoard(lead({ stageEnteredAt: days(30) }), stage({ kind: "WON" }), NOW), true);
  assert.equal(visibleOnBoard(lead({ stageEnteredAt: days(90) }), stage({ kind: "WON" }), NOW), false);
});

test("an empty board reports zeroes rather than NaN", () => {
  const b = board([], [], NOW);
  assert.deepEqual(
    [b.openValue, b.forecast, b.openCount, b.wonValue, b.stale],
    [0, 0, 0, 0, 0],
  );
});

test("sortLeads: age oldest first, value highest first, due soonest first with undated last", async () => {
  const { sortLeads } = await import("./pipeline.ts");
  const a = lead({ id: "a", stageEnteredAt: days(1), estimatedValue: 5, nextActionAt: null });
  const b = lead({ id: "b", stageEnteredAt: days(9), estimatedValue: 50, nextActionAt: days(-2) });
  const c = lead({ id: "c", stageEnteredAt: days(4), estimatedValue: 20, nextActionAt: days(3) });
  assert.deepEqual(sortLeads([a, b, c], "age").map((l) => l.id), ["b", "c", "a"]);
  assert.deepEqual(sortLeads([a, b, c], "value").map((l) => l.id), ["b", "c", "a"]);
  assert.deepEqual(sortLeads([a, b, c], "due").map((l) => l.id), ["c", "b", "a"]);
});

test("dwell and dueIn", async () => {
  const { dwell, dueIn } = await import("./pipeline.ts");
  assert.equal(dwell(lead({ stageEnteredAt: days(7) }), stage({ staleAfter: 14 }), NOW), 0.5);
  assert.equal(dwell(lead({ stageEnteredAt: days(70) }), stage({ staleAfter: 14 }), NOW), 1);
  assert.equal(dwell(lead(), stage({ staleAfter: 0 }), NOW), null);
  assert.equal(dwell(lead(), stage({ kind: "WON", staleAfter: 7 }), NOW), null);
  assert.equal(dueIn(lead({ nextActionAt: days(3) }), NOW), -3);
  assert.equal(dueIn(lead({ nextActionAt: days(-2) }), NOW), 2);
  assert.equal(dueIn(lead(), NOW), null);
});

test("ribbon shares open columns by value, floored, summing to one", async () => {
  const { ribbon } = await import("./pipeline.ts");
  const s1 = stage({ id: "s1" });
  const s2 = stage({ id: "s2" });
  const won = stage({ id: "w", kind: "WON" });
  const leads = [
    lead({ id: "1", stageId: "s1", estimatedValue: 99_000 }),
    lead({ id: "2", stageId: "s2", estimatedValue: 1_000 }),
    lead({ id: "3", stageId: "w", estimatedValue: 1_000_000 }),
  ];
  const segs = ribbon(board([s1, s2, won], leads, NOW).columns, 0.1);
  assert.equal(segs.length, 2);
  assert.ok(segs[1]!.share >= 0.09, "thin column keeps the floor");
  assert.ok(Math.abs(segs[0]!.share + segs[1]!.share - 1) < 1e-9);
  assert.equal(ribbon([], 0.1).length, 0);
  const even = ribbon(board([s1, s2], [], NOW).columns);
  assert.equal(even[0]!.share, 0.5);
});
