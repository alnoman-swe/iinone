import { test } from "node:test";
import assert from "node:assert/strict";

import { competenceFlags, holds, parseIafCodes, standing, uncovered, type Allocation } from "./competence.ts";

const now = new Date("2026-11-23T00:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const intervals = { witnessMonths: 36, evaluationMonths: 12 };
const alloc = (o: Partial<Allocation> = {}): Allocation => ({ scheme: "ISO9001", iafCode: 4, function: "AUDIT", expiresAt: null, withdrawnAt: null, ...o });
const rec = (kind: string, date: string, o: Record<string, unknown> = {}) => ({ kind, date: d(date), expiresAt: null, outcome: "", title: kind, ...o });

test("IAF codes parse loosely and keep only real codes", () => {
  assert.deepEqual(parseIafCodes("22, 3;3 x 99 0"), [3, 22]);
  assert.deepEqual(parseIafCodes(""), []);
});

test("an allocation counts only for its standard, code and function, while live", () => {
  const a = [alloc(), alloc({ iafCode: 17, withdrawnAt: d("2026-01-01") }), alloc({ iafCode: 28, expiresAt: d("2026-06-01") })];
  assert.equal(holds(a, "ISO9001", 4, "AUDIT", now), true);
  assert.equal(holds(a, "ISO14001", 4, "AUDIT", now), false);
  assert.equal(holds(a, "ISO9001", 4, "REVIEW", now), false);
  assert.equal(holds(a, "ISO9001", 17, "AUDIT", now), false, "withdrawn");
  assert.equal(holds(a, "ISO9001", 28, "AUDIT", now), false, "expired");
});

test("coverage lists every standard × code the allocations miss", () => {
  const gaps = uncovered(["ISO9001", "ISO14001"], [4, 12], [alloc(), alloc({ scheme: "ISO14001", iafCode: 12 })], "AUDIT", now);
  assert.deepEqual(gaps, [
    { scheme: "ISO9001", iafCode: 12 },
    { scheme: "ISO14001", iafCode: 4 },
  ]);
  assert.deepEqual(uncovered(["ISO9001"], [], [], "AUDIT", now), [], "a client with no codes has nothing to cover");
});

test("a complete, current auditor file has no flags", () => {
  const flags = competenceFlags(
    { roles: ["AUDITOR"], allocations: [alloc()], records: [rec("INDUCTION", "2024-01-10"), rec("WITNESS", "2025-03-01", { outcome: "SATISFACTORY" }), rec("EVALUATION", "2026-06-01")] },
    intervals,
    now,
  );
  assert.deepEqual(flags, []);
  assert.equal(standing(flags), "OK");
});

test("a new auditor is flagged for induction, witnessing, evaluation and codes", () => {
  const texts = competenceFlags({ roles: ["AUDITOR"], allocations: [], records: [] }, intervals, now).map((f) => f.text);
  assert.deepEqual(texts, ["Induction not recorded", "Never witnessed", "No performance evaluation yet", "No IAF codes allocated for auditing"]);
});

test("an unsatisfactory witness does not count, and an old one is overdue", () => {
  const base = [rec("INDUCTION", "2020-01-01"), rec("EVALUATION", "2026-06-01")];
  const failed = competenceFlags({ roles: ["AUDITOR"], allocations: [alloc()], records: [...base, rec("WITNESS", "2026-01-01", { outcome: "UNSATISFACTORY" })] }, intervals, now);
  assert.equal(failed[0].text, "Never witnessed");
  const old = competenceFlags({ roles: ["AUDITOR"], allocations: [alloc()], records: [...base, rec("WITNESS", "2023-01-01", { outcome: "SATISFACTORY" })] }, intervals, now);
  assert.match(old[0].text, /Witness overdue since 2026-01-01/);
  assert.equal(standing(old), "ACTION");
});

test("expired training flags unless renewed by a newer record of the same title", () => {
  const base = [rec("INDUCTION", "2020-01-01"), rec("EVALUATION", "2026-06-01")];
  const lapsed = rec("TRAINING", "2023-01-01", { title: "ISO 9001 lead auditor", expiresAt: d("2026-01-01") });
  const flags = competenceFlags({ roles: ["TECHNICAL_REVIEWER"], allocations: [alloc({ function: "REVIEW" })], records: [...base, lapsed] }, intervals, now);
  assert.deepEqual(flags.map((f) => f.text), ["ISO 9001 lead auditor expired"]);
  const renewed = rec("TRAINING", "2026-02-01", { title: "ISO 9001 lead auditor", expiresAt: d("2029-02-01") });
  assert.deepEqual(competenceFlags({ roles: ["TECHNICAL_REVIEWER"], allocations: [alloc({ function: "REVIEW" })], records: [...base, lapsed, renewed] }, intervals, now), []);
});

test("sales and admin staff are not assessed", () => {
  assert.deepEqual(competenceFlags({ roles: ["SALES", "ADMIN"], allocations: [], records: [] }, intervals, now), []);
});
