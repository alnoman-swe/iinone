"use client";

import { useState, useTransition } from "react";
import { Copy, Envelope, LinkSimple, PaperPlaneTilt, Printer, Trash } from "@/components/icons";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Req, Spinner } from "@/components/ui";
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
  const [busy, setBusy] = useState<string | null>(null);
  const [payUrl, setPayUrl] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const act = useAction();
  const { notify } = useToast();

  /** Runs one button's action: a spinner on that button, a toast either way. */
  const run = (key: string, fn: () => Promise<Result | void>, onOk?: (r: Result) => void, done?: string) => {
    setBusy(key);
    start(async () => {
      let result: Result = {};
      const ok = await act(async () => (result = (await fn()) ?? {}));
      setBusy(null);
      if (!ok) return;
      onOk?.(result);
      if (done) notify(done);
    });
  };
  const icon = (key: string, glyph: React.ReactNode) => (busy === key ? <Spinner /> : glyph);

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
            onClick={() => run("issue", () => issueInvoice(invoiceId), undefined, `${credit ? "Credit note" : "Invoice"} issued`)}
          >
            {icon("issue", <PaperPlaneTilt size={14} aria-hidden />)} Issue {credit ? "credit note" : "invoice"}
          </button>
        )}

        {live && (
          <button
            className="btn"
            disabled={pending}
            onClick={() =>
              run(
                "email",
                () => emailInvoice(invoiceId),
                (r) =>
                  r.status === "PENDING"
                    ? notify("Recorded in the outbox — no email transport is configured.", "info")
                    : notify("Emailed to the client"),
              )
            }
          >
            {icon("email", <Envelope size={14} aria-hidden />)} Email to client
          </button>
        )}

        {live && !credit && balance > 0 && (
          <button
            className="btn btn-quiet"
            disabled={pending}
            onClick={() => run("link", () => createPaymentIntent(invoiceId), (r) => setPayUrl(r.url ?? null), "Payment link created")}
          >
            {icon("link", <LinkSimple size={14} aria-hidden />)} Payment link
          </button>
        )}

        {live && !credit && (
          <button
            className="btn btn-quiet"
            disabled={pending}
            onClick={() => run("credit", () => createCreditNote(invoiceId), undefined, "Credit note raised")}
          >
            {icon("credit", <Copy size={14} aria-hidden />)} Raise credit note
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
              "void",
              () => voidInvoice(invoiceId, String(fd.get("reason") ?? "")),
              () => setVoiding(false),
              `${credit ? "Credit note" : "Invoice"} voided`,
            )
          }
        >
          <label className="min-w-56 flex-1">
            <span className="label">
              Reason for voiding
              <Req />
            </span>
            <input name="reason" required className="input" placeholder="Raised against the wrong cycle" />
          </label>
          <button className="btn btn-danger" disabled={pending}>
            {busy === "void" && <Spinner />}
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

    </div>
  );
}
