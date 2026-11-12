"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "@/components/icons";
import { saveInvoice } from "@/app/invoice-actions";
import { totals, type LineInput } from "@iinone/core/invoice";
import { fmtMoneyExact, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";

/**
 * Line editing for a draft. The totals under the table are computed with the
 * same `totals()` the server and the PDF use, so what the administrator agrees
 * to on screen is arithmetically the document that gets issued.
 */

type Row = LineInput & { key: number };

export function InvoiceEditor({
  invoiceId,
  currency,
  fxBase,
  fxRate,
  defaultTaxRate,
  defaultTaxLabel,
  title,
  notes,
  lines,
}: {
  invoiceId: string;
  currency: string;
  fxBase: string;
  fxRate: number;
  defaultTaxRate: number;
  defaultTaxLabel: string;
  title: string;
  notes: string;
  lines: LineInput[];
}) {
  const [rows, setRows] = useState<Row[]>(
    lines.map((l, i) => ({ ...l, key: i })),
  );
  const [rate, setRate] = useState(defaultTaxRate);
  const [cur, setCur] = useState(currency);
  const [fx, setFx] = useState(fxRate);
  const [pending, start] = useTransition();
  const run = useAction();
  const { notify } = useToast();

  const set = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const add = () =>
    setRows((rs) => [
      ...rs,
      { key: Math.max(0, ...rs.map((r) => r.key)) + 1, label: "", qty: 1, unit: 0, taxRate: rate },
    ]);

  const t = totals(rows, [], fx);
  const foreign = fxBase && cur !== fxBase;

  // onSubmit, not `action=`: React clears a form after an action, which would lose a refused edit.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    start(async () => {
      if (await run(() => saveInvoice(invoiceId, formData))) notify("Draft saved");
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Description</span>
          <input name="title" defaultValue={title} className="input" placeholder="What this covers" />
        </label>

        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="label">Currency</span>
            <input
              name="currency"
              value={cur}
              onChange={(e) => setCur(e.target.value.toUpperCase())}
              maxLength={3}
              className="input num"
            />
          </label>
          <label className="block">
            <span className="label">Tax %</span>
            <input
              name="defaultTaxRate"
              type="number"
              step="0.01"
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
              className="input num"
            />
          </label>
          <label className="block">
            <span className="label">Tax label</span>
            <input name="defaultTaxLabel" defaultValue={defaultTaxLabel} className="input" />
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="data w-full">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col" className="w-24 text-right">Qty</th>
              <th scope="col" className="w-32 text-right">Unit</th>
              <th scope="col" className="w-24 text-right">Tax %</th>
              <th scope="col" className="w-32 text-right">Amount</th>
              <th scope="col" className="w-10">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>
                  <input
                    name="label"
                    value={r.label}
                    onChange={(e) => set(r.key, { label: e.target.value })}
                    className="input input-dense w-full"
                    placeholder="Audit time — Stage 2"
                    aria-label="Description"
                  />
                </td>
                <td>
                  <input
                    name="qty"
                    type="number"
                    step="0.01"
                    value={r.qty}
                    onChange={(e) => set(r.key, { qty: Number(e.target.value) })}
                    aria-label="Quantity"
                    className="input input-dense num w-full text-right"
                  />
                </td>
                <td>
                  <input
                    name="unit"
                    type="number"
                    step="0.01"
                    value={r.unit}
                    onChange={(e) => set(r.key, { unit: Number(e.target.value) })}
                    aria-label="Unit price"
                    className="input input-dense num w-full text-right"
                  />
                </td>
                <td>
                  <input
                    name="taxRate"
                    type="number"
                    step="0.01"
                    value={r.taxRate}
                    onChange={(e) => set(r.key, { taxRate: Number(e.target.value) })}
                    aria-label="Tax rate percent"
                    className="input input-dense num w-full text-right"
                  />
                </td>
                <td className="num text-right">{fmtMoneyExact(r.qty * r.unit, cur)}</td>
                <td>
                  {/* Removing the last line is allowed here; issuing is what refuses an empty document. */}
                  <button
                    type="button"
                    aria-label={`Remove ${r.label || "line"}`}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    className="btn btn-quiet btn-sm"
                  >
                    <X size={14} aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <button type="button" onClick={add} className="btn btn-quiet btn-sm">
        <Plus size={14} aria-hidden /> Add line
      </button>

      <div className="ml-auto max-w-xs space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-muted">Subtotal</span>
          <span className="num">{fmtMoneyExact(t.subtotal, cur)}</span>
        </div>
        {t.taxByRate.map((b) => (
          <div key={b.rate} className="flex justify-between">
            <span className="text-muted">
              {b.label} {b.rate}% on {fmtMoneyExact(b.base, cur)}
            </span>
            <span className="num">{fmtMoneyExact(b.tax, cur)}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-ink pt-1.5 text-base font-semibold">
          <span>Total</span>
          <span className="num">{fmtMoneyExact(t.total, cur)}</span>
        </div>
      </div>

      {/*
        The rate is captured now and frozen at issue. Accounting needs the
        historical rate, not today's — so this is typed in, never fetched.
      */}
      {foreign && (
        <label className="block max-w-xs">
          <span className="label">
            Rate to {fxBase}, frozen when issued
          </span>
          <input
            name="fxRate"
            type="number"
            step="0.000001"
            value={fx}
            onChange={(e) => setFx(Number(e.target.value))}
            className="input num"
          />
          <p className="help mt-1">
            {fmtMoneyExact(t.total, cur)} = {fmtMoneyExact(t.baseTotal, fxBase)}
          </p>
        </label>
      )}
      {!foreign && <input type="hidden" name="fxRate" value={1} />}

      <label className="block">
        <span className="label">Notes printed on the document</span>
        <textarea name="notes" defaultValue={notes} rows={2} className="input" />
      </label>

      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save draft"}
        </button>
      </div>
    </form>
  );
}
