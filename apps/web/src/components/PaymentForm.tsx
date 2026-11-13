"use client";

import { useTransition } from "react";
import { X } from "@/components/icons";
import { deletePayment, recordPayment } from "@/app/invoice-actions";
import { PAYMENT_METHODS } from "@iinone/core/domain";
import { useToast } from "@/components/Toast";
import { fmtDate, fmtMoneyExact, Req, Spinner } from "@/components/ui";
import { useAction } from "@/components/ActionForm";

/**
 * Recording money by hand, and the history of what has already landed.
 *
 * The amount defaults to the full balance because settling in full is the
 * common case; a part payment is a deliberate edit rather than the default.
 */
export function PaymentForm({
  invoiceId,
  currency,
  balance,
  payments,
  editable,
  todayKey,
}: {
  invoiceId: string;
  currency: string;
  balance: number;
  payments: { id: string; amount: number; method: string; reference: string; receivedAt: Date }[];
  editable: boolean;
  /** `YYYY-MM-DD`, the office's date (todayIn(bodyZone)): the default received date, never the browser's UTC date. */
  todayKey: string;
}) {
  const [pending, start] = useTransition();
  const { confirm, notify } = useToast();
  const run = useAction();

  // onSubmit, not `action=`: React clears a form after an action, which would lose a refused entry.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    start(async () => {
      if (await run(() => recordPayment(invoiceId, formData))) notify("Payment recorded");
    });
  };

  return (
    <div className="space-y-4">
      {payments.length > 0 && (
        <table className="data w-full">
          <thead>
            <tr>
              <th scope="col">Received</th>
              <th scope="col">Method</th>
              <th scope="col">Reference</th>
              <th scope="col" className="text-right">Amount</th>
              {editable && <th scope="col" className="w-10">
                <span className="sr-only">Actions</span>
              </th>}
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="num">{fmtDate(p.receivedAt)}</td>
                <td>{PAYMENT_METHODS[p.method as keyof typeof PAYMENT_METHODS] ?? p.method}</td>
                <td className="num text-muted">{p.reference || "—"}</td>
                <td className="num text-right">{fmtMoneyExact(p.amount, currency)}</td>
                {editable && (
                  <td>
                    <button
                      aria-label="Remove payment"
                      className="btn btn-quiet btn-sm"
                      disabled={pending}
                      onClick={async () => {
                        if (
                          !(await confirm(
                            `Remove the ${fmtMoneyExact(p.amount, currency)} payment received ${fmtDate(p.receivedAt)}?`,
                            { tone: "danger", confirmLabel: "Remove" },
                          ))
                        )
                          return;
                        start(async () => {
                          if (await run(() => deletePayment(p.id))) notify("Payment removed");
                        });
                      }}
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editable && balance > 0 && (
        <form onSubmit={submit} className="no-print flex flex-wrap items-end gap-2">
          <label className="w-32">
            <span className="label">
              Amount
              <Req />
            </span>
            <input
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              defaultValue={balance.toFixed(2)}
              required
              className="input num"
            />
          </label>
          <label className="w-40">
            <span className="label">Method</span>
            <select name="method" className="input">
              {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="w-44">
            <span className="label">Reference</span>
            <input name="reference" className="input" placeholder="Bank ref" />
          </label>
          <label className="w-40">
            <span className="label">Received</span>
            <input
              name="receivedAt"
              type="date"
              defaultValue={todayKey}
              className="input num"
            />
          </label>
          <button className="btn" disabled={pending} aria-busy={pending}>
            {pending && <Spinner />}
            {pending ? "Recording…" : "Record payment"}
          </button>
        </form>
      )}

    </div>
  );
}
