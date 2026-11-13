import test from "node:test";
import assert from "node:assert/strict";

import {
  ageing,
  creditNoteFrom,
  daysOverdue,
  draftsFromSchedule,
  dueDateFrom,
  receivables,
  statusOf,
  totals,
  type LineInput,
} from "./invoice.ts";
import { computeFees, type FeeInput } from "./manday/fees.ts";
import { computeAudit } from "./manday/index.ts";

const line = (over: Partial<LineInput> = {}): LineInput => ({
  label: "Audit time",
  qty: 1,
  unit: 100,
  taxRate: 0,
  ...over,
});

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// ------------------------------------------------------------------- totals

test("totals multiplies qty by unit and sums", () => {
  const t = totals([line({ qty: 3, unit: 550 }), line({ qty: 1, unit: 400 })]);
  assert.equal(t.subtotal, 2050);
  assert.equal(t.tax, 0);
  assert.equal(t.total, 2050);
});

test("tax is banded per rate, not per line", () => {
  const t = totals([
    line({ label: "Audit time", qty: 4, unit: 550, taxRate: 15, taxLabel: "VAT" }),
    line({ label: "Travel", qty: 1, unit: 275, taxRate: 15, taxLabel: "VAT" }),
    line({ label: "Expenses", qty: 1, unit: 400, taxRate: 0 }),
  ]);

  assert.equal(t.subtotal, 2875);
  assert.equal(t.taxByRate.length, 1, "one band, both 15% lines merged");
  assert.equal(t.taxByRate[0].base, 2475, "zero-rated line excluded from the band");
  assert.equal(t.taxByRate[0].tax, 371.25);
  assert.equal(t.total, 3246.25);
});

test("mixed rates produce one band each, ordered by rate", () => {
  const t = totals([
    line({ qty: 1, unit: 100, taxRate: 20, taxLabel: "VAT" }),
    line({ qty: 1, unit: 100, taxRate: 5, taxLabel: "Reduced" }),
  ]);
  assert.deepEqual(
    t.taxByRate.map((b) => [b.rate, b.tax]),
    [
      [5, 5],
      [20, 20],
    ],
  );
  assert.equal(t.total, 225);
});

test("banding avoids the per-line rounding drift", () => {
  // Three lines whose individual tax each round up half a cent. Rounding per
  // line then summing gives 0.03; banding gives the correct 0.02.
  const lines = Array.from({ length: 3 }, () => line({ qty: 1, unit: 0.05, taxRate: 15 }));
  const t = totals(lines);
  assert.equal(t.subtotal, 0.15);
  assert.equal(t.tax, 0.02);
});

test("payments reduce the balance and convert at the frozen rate", () => {
  const t = totals([line({ qty: 1, unit: 1000 })], [{ amount: 250 }, { amount: 100 }], 0.8);
  assert.equal(t.paid, 350);
  assert.equal(t.balance, 650);
  assert.equal(t.baseTotal, 800);
});

// ------------------------------------------------------------------- status

const issued = { status: "ISSUED", issueDate: d("2026-01-01"), dueDate: d("2026-01-31") };

test("a draft is a draft whatever the money says", () => {
  const t = totals([line()]);
  assert.equal(statusOf({ status: "DRAFT", issueDate: null, dueDate: null }, t, d("2027-01-01")), "DRAFT");
});

test("void beats everything", () => {
  const t = totals([line()], [{ amount: 100 }]);
  assert.equal(statusOf({ ...issued, status: "VOID" }, t, d("2026-01-02")), "VOID");
});

test("settled in full is PAID even when late", () => {
  const t = totals([line({ unit: 100 })], [{ amount: 100 }]);
  assert.equal(statusOf(issued, t, d("2026-06-01")), "PAID");
});

test("a fraction of a cent outstanding still counts as paid", () => {
  const t = totals([line({ unit: 100 })], [{ amount: 99.998 }]);
  assert.equal(statusOf(issued, t, d("2026-01-02")), "PAID");
});

test("OVERDUE takes precedence over PART_PAID", () => {
  // The whole point: a half-paid invoice three weeks late must show up on the
  // collections screen, not hide behind a reassuring 'part paid' badge.
  const t = totals([line({ unit: 1000 })], [{ amount: 400 }]);
  assert.equal(statusOf(issued, t, d("2026-02-21")), "OVERDUE");
});

test("part paid and not yet due reads PART_PAID", () => {
  const t = totals([line({ unit: 1000 })], [{ amount: 400 }]);
  assert.equal(statusOf(issued, t, d("2026-01-15")), "PART_PAID");
});

test("the due date boundary", () => {
  const t = totals([line({ unit: 1000 })]);
  assert.equal(statusOf(issued, t, d("2026-01-31")), "ISSUED", "due today is not yet overdue");
  assert.equal(
    statusOf(issued, t, new Date(d("2026-01-31").getTime() + 1)),
    "OVERDUE",
    "a millisecond past due is overdue",
  );
});

test("a credit note is never overdue", () => {
  const t = totals([line({ qty: -1, unit: 500 })]);
  assert.equal(statusOf({ ...issued, dueDate: null }, t, d("2027-01-01")), "ISSUED");
});

test("daysOverdue floors to whole days and never goes negative", () => {
  assert.equal(daysOverdue(d("2026-01-31"), d("2026-01-01")), 0);
  assert.equal(daysOverdue(d("2026-01-01"), d("2026-01-31")), 30);
  assert.equal(daysOverdue(null, d("2026-01-31")), 0);
});

test("standard terms are 30 days from issue", () => {
  assert.equal(dueDateFrom(d("2026-01-01")).toISOString(), d("2026-01-31").toISOString());
});

// --------------------------------------------------------------- generation

const FEES: FeeInput = {
  currency: "USD",
  dayRate: 550,
  travelDaysPerVisit: 1,
  travelDayRate: 275,
  expensesPerVisit: 400,
  annualFee: 350,
  applicationFee: 300,
  certificateFee: 250,
  annualIncreasePercent: 4,
};

const schedule = () =>
  computeFees(
    computeAudit({
      schemes: [{ scheme: "ISO9001" }],
      sites: [{ id: "s1", name: "Head office", employees: 45, isHeadOffice: true }],
      shifts: { count: 1, identical: true },
      adjustments: [],
      integrated: false,
    }),
    FEES,
  );

test("one draft per fee-schedule row, lines carried across intact", () => {
  const fees = schedule();
  const drafts = draftsFromSchedule(fees);

  assert.equal(drafts.length, fees.years.length);
  assert.equal(drafts.length, 5, "stage 1, stage 2, two surveillances, recertification");

  drafts.forEach((draft, i) => {
    assert.equal(draft.lines.length, fees.years[i].lines.length);
    assert.equal(draft.scheduleStage, fees.years[i].stage);
    assert.match(draft.title, /^Year \d/);
  });
});

test("a generated invoice totals exactly what the proposal quoted", () => {
  // The guarantee the whole design rests on: the client is billed the number
  // they were quoted, to the cent, because both go through the same rounding.
  const fees = schedule();
  const drafts = draftsFromSchedule(fees);

  drafts.forEach((draft, i) => {
    assert.equal(totals(draft.lines).total, fees.years[i].total);
  });

  const billed = drafts.reduce((sum, dr) => sum + totals(dr.lines).total, 0);
  assert.equal(Math.round(billed * 100) / 100, fees.total);
});

test("the default tax rate is stamped onto every generated line", () => {
  const drafts = draftsFromSchedule(schedule(), 15, "VAT");
  const rates = new Set(drafts.flatMap((dr) => dr.lines.map((l) => l.taxRate)));
  assert.deepEqual([...rates], [15]);
});

test("a credit note negates quantity but keeps the price charged", () => {
  const parent = { number: "IINONE/INV/2026/0007", currency: "USD", title: "Year 1" };
  const note = creditNoteFrom(parent, [line({ qty: 4, unit: 550, taxRate: 15 })]);

  assert.match(note.title, /IINONE\/INV\/2026\/0007/);
  assert.equal(note.lines[0].qty, -4);
  assert.equal(note.lines[0].unit, 550, "unit stays the price that was charged");
  assert.equal(note.lines[0].taxRate, 15, "tax is credited at the rate it was charged");
  assert.equal(totals(note.lines).total, -2530);
});

test("crediting an already-negative line does not flip it back to positive", () => {
  const note = creditNoteFrom({ number: null, currency: "USD", title: "x" }, [line({ qty: -2 })]);
  assert.equal(note.lines[0].qty, -2);
});

// ------------------------------------------------------------------- ageing

const row = (balance: number, dueDate: Date | null) => ({ balance, dueDate });
const now = d("2026-03-01");

test("ageing buckets by days past due, inclusive upper bounds", () => {
  const buckets = ageing(
    [
      row(100, d("2026-03-10")), // not due
      row(200, d("2026-03-01")), // due today -> 0 days -> current
      row(300, d("2026-02-28")), // 1 day
      row(400, d("2026-01-30")), // 30 days
      row(500, d("2026-01-29")), // 31 days
      row(600, d("2025-12-31")), // 60 days
      row(700, d("2025-12-30")), // 61 days
    ],
    now,
  );

  assert.deepEqual(
    buckets.map((b) => [b.key, b.count, b.amount]),
    [
      ["CURRENT", 2, 300],
      ["D1_30", 2, 700],
      ["D31_60", 2, 1100],
      ["D60_PLUS", 1, 700],
    ],
  );
});

test("settled rows are excluded from ageing", () => {
  const buckets = ageing([row(0, d("2025-01-01")), row(0.004, d("2025-01-01"))], now);
  assert.equal(
    buckets.reduce((n, b) => n + b.count, 0),
    0,
  );
});

test("receivables sums the four register figures", () => {
  const r = receivables([
    { kind: "INVOICE", total: 1000, paid: 1000, balance: 0, overdue: false },
    { kind: "INVOICE", total: 500, paid: 100, balance: 400, overdue: true },
    { kind: "INVOICE", total: 250, paid: 0, balance: 250, overdue: false },
  ]);
  assert.deepEqual(r, { billed: 1750, settled: 1100, outstanding: 650, overdue: 400 });
});

test("a credit note is not counted twice against receivables", () => {
  // Issuing a credit note posts an OFFSET payment on its parent, so the credit
  // already shows in that invoice's `paid`. Counting the note's own negative
  // balance as well made outstanding smaller than overdue — impossible.
  const r = receivables([
    { kind: "INVOICE", total: 500, paid: 500, balance: 0, overdue: false },
    { kind: "CREDIT_NOTE", total: -500, paid: 0, balance: -500, overdue: false },
    { kind: "INVOICE", total: 800, paid: 0, balance: 800, overdue: true },
  ]);

  assert.equal(r.outstanding, 800);
  assert.equal(r.overdue, 800);
  assert.ok(r.outstanding >= r.overdue, "outstanding can never be less than overdue");
});

test("an invoice turns overdue at the office's midnight, not the server's", async () => {
  const { todayIn } = await import("./timezone.ts");
  const t = { subtotal: 100, taxByRate: [], tax: 0, total: 100, paid: 0, balance: 100, baseTotal: 100 };
  const inv = { status: "ISSUED", issueDate: d("2026-10-13"), dueDate: d("2026-11-12") };
  // 23:59 on the due date in Dhaka (17:59 UTC): still due today.
  assert.equal(statusOf(inv, t, todayIn("Asia/Dhaka", new Date("2026-11-12T17:59:00Z"))), "ISSUED");
  // 00:01 the next day in Dhaka (18:01 UTC, still 12 Nov in UTC): overdue by one day.
  const after = todayIn("Asia/Dhaka", new Date("2026-11-12T18:01:00Z"));
  assert.equal(statusOf(inv, t, after), "OVERDUE");
  assert.equal(daysOverdue(inv.dueDate, after), 1);
  // Same instant in Los Angeles is still 12 Nov: not overdue.
  assert.equal(statusOf(inv, t, todayIn("America/Los_Angeles", new Date("2026-11-12T18:01:00Z"))), "ISSUED");
});
