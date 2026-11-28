import test from "node:test";
import assert from "node:assert/strict";
import { creditNoteFrom, totals } from "./invoice.ts";
import { money } from "./manday/fees.ts";

// money() = Math.round(n * 100) / 100: binary floats and Math.round's half-toward-+∞ rule.

test("BUG: half-cent VAT rounds down because of float error (1010.10 @ 15% = 151.515 -> 151.51)", () => {
  const t = totals([{ label: "Audit", qty: 1, unit: 1010.1, taxRate: 15 }]);
  assert.equal(t.tax, 151.52);
});

test("BUG: money(1.005) is 1, not 1.01", () => {
  assert.equal(money(1.005), 1.01);
});

test("BUG: a full credit note does not mirror its invoice (half-cent rounds toward +inf)", () => {
  const lines = [{ label: "Fee", qty: 1, unit: 2.3, taxRate: 5 }];
  const inv = totals(lines);
  const cn = totals(creditNoteFrom({ number: "X", currency: "USD", title: "" }, lines).lines);
  assert.equal(cn.total, -inv.total, `invoice ${inv.total}, credit note ${cn.total}`);
});
