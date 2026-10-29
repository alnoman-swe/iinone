"use client";

import { useState, useTransition } from "react";
import { Copy, Envelope, LinkSimple, PaperPlaneTilt, Printer, Trash } from "@/components/icons";
import {
  createCreditNote,
  createPaymentIntent,
  emailInvoice,
  issueInvoice,
  voidInvoice,
} from "@/app/invoice-actions";

type Result = { error?: string; ok?: boolean; url?: string; status?: string };

/**
 * Every button here maps to one guarded action. The UI hides what is not
 * available, but the server refuses it independently — this component is a
 * convenience, never the control.
 */
export function InvoiceActions({
  invoiceId,
  status,
  kind,
  hasPayments,
  balance,
}: {
  invoiceId: string;
  status: string;
  kind: string;
  hasPayments: boolean;
  balance: number;
}) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [payUrl, setPayUrl] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);

  const run = (fn: () => Promise<Result | void>, onOk?: (r: Result) => void) =>
    start(async () => {
      const r = (await fn()) ?? {};
      setMessage(r.error ?? null);
      if (!r.error) onOk?.(r);
    });

  const draft = status === "DRAFT";
  const live = status !== "DRAFT" && status !== "VOID";
  const credit = kind === "CREDIT_NOTE";

  return (
    <div className="no-print space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {draft && (
          <button
            className="btn"
            disabled={pending}
            onClick={() => run(() => issueInvoice(invoiceId))}
          >
            <PaperPlaneTilt size={14} aria-hidden /> Issue {credit ? "credit note" : "@iinone/core/invoice"}
          </button>
        )}

        {live && (
          <button
            className="btn"
            disabled={pending}
            onClick={() =>
              run(
                () => emailInvoice(invoiceId),
                (r) =>
                  setMessage(
                    r.status === "PENDING"
                      ? "Recorded in the outbox — no email transport is configured."
                      : "Sent.",
                  ),
              )
            }
          >
            <Envelope size={14} aria-hidden /> Email to client
          </button>
        )}

        {live && !credit && balance > 0 && (
          <button
            className="btn btn-quiet"
            disabled={pending}
            onClick={() => run(() => createPaymentIntent(invoiceId), (r) => setPayUrl(r.url ?? null))}
          >
            <LinkSimple size={14} aria-hidden /> Payment link
          </button>
        )}

        {live && !credit && (
          <button
            className="btn btn-quiet"
            disabled={pending}
            onClick={() => run(() => createCreditNote(invoiceId))}
          >
            <Copy size={14} aria-hidden /> Raise credit note
          </button>
        )}

        <button type="button" className="btn btn-quiet" onClick={() => window.print()}>
          <Printer size={14} aria-hidden /> Print
        </button>

        {status !== "VOID" && !hasPayments && (
          <button className="btn btn-danger" disabled={pending} onClick={() => setVoiding((v) => !v)}>
            <Trash size={14} aria-hidden /> Void
          </button>
        )}
      </div>

      {/*
        Voiding asks for a reason rather than just confirming: the audit trail
        has to say why a numbered document was withdrawn.
      */}
      {voiding && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-xl border border-error/30 bg-error-container/40 px-4 py-3"
          action={(fd) =>
            run(
              () => voidInvoice(invoiceId, String(fd.get("reason") ?? "")),
              () => setVoiding(false),
            )
          }
        >
          <label className="min-w-56 flex-1">
            <span className="label">Reason for voiding</span>
            <input name="reason" required className="input" placeholder="Raised against the wrong cycle" />
          </label>
          <button className="btn btn-danger" disabled={pending}>
            Confirm void
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setVoiding(false)}>
            Cancel
          </button>
        </form>
      )}

      {payUrl && (
        <p className="stamp break-all">
          Payment link:{" "}
          <a className="underline" href={payUrl}>
            {payUrl}
          </a>
        </p>
      )}

      {message && <p role="alert" className="text-xs text-pen-red">{message}</p>}
    </div>
  );
}
