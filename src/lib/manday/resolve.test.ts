import { test } from "node:test";
import assert from "node:assert/strict";

import { TABLES } from "./tables.ts";
import {
  bandDiff,
  parseBands,
  resolveTable,
  resolveTables,
  validateBands,
  type TableConfig,
} from "./resolve.ts";

const cfg = (over: Partial<TableConfig> = {}): TableConfig => ({
  scheme: "ISO9001",
  verifiedAt: null,
  controlledCopy: "",
  bandOverrides: "",
  ...over,
});

test("no config leaves the shipped baseline untouched", () => {
  assert.deepEqual(resolveTable(TABLES.ISO9001), TABLES.ISO9001);
  assert.equal(resolveTable(TABLES.ISO9001, cfg()).bands, TABLES.ISO9001.bands);
});

test("verified is derived from the sign-off date, not stored twice", () => {
  assert.equal(resolveTable(TABLES.ISO9001, cfg()).verified, false);
  assert.equal(
    resolveTable(TABLES.ISO9001, cfg({ verifiedAt: new Date("2026-01-01") })).verified,
    true,
  );
});

test("an override replaces the band array wholesale", () => {
  const t = resolveTable(
    TABLES.ISO9001,
    cfg({ bandOverrides: JSON.stringify([{ upTo: 10, days: 3 }, { upTo: 50, days: 6 }]) }),
  );
  assert.deepEqual(t.bands, [{ upTo: 10, days: 3 }, { upTo: 50, days: 6 }]);
  // The baseline itself must survive, so the diff always has something to show.
  assert.equal(TABLES.ISO9001.bands[0].days, 1.5);
});

test("a malformed override falls back to baseline rather than throwing", () => {
  for (const bad of ["{oops", "[]", "null", '[{"upTo":10}]', '[{"upTo":10,"days":-1}]']) {
    assert.deepEqual(
      resolveTable(TABLES.ISO9001, cfg({ bandOverrides: bad })).bands,
      TABLES.ISO9001.bands,
      bad,
    );
  }
});

test("bands must ascend, or the lookup would never reach the later ones", () => {
  assert.equal(validateBands([{ upTo: 10, days: 1 }, { upTo: 5, days: 2 }]), false);
  assert.equal(validateBands([{ upTo: 5, days: 2 }, { upTo: 10, days: 1 }]), true);
  assert.equal(parseBands(""), null);
});

test("resolveTables returns every scheme, configured or not", () => {
  const all = resolveTables([cfg({ verifiedAt: new Date("2026-01-01") })]);
  assert.deepEqual(Object.keys(all).sort(), Object.keys(TABLES).sort());
  assert.equal(all.ISO9001.verified, true);
  assert.equal(all.ISO14001.verified, false);
});

test("the diff matches bands on their threshold, so a removed band shows as a gap", () => {
  const base = { ...TABLES.ISO9001, bands: [{ upTo: 5, days: 1.5 }, { upTo: 10, days: 2 }] };
  const rows = bandDiff(base, { ...base, bands: [{ upTo: 5, days: 2.5 }] });

  assert.deepEqual(rows, [
    { upTo: 5, baseline: 1.5, inUse: 2.5, changed: true },
    { upTo: 10, baseline: 2, inUse: null, changed: true },
  ]);
});
