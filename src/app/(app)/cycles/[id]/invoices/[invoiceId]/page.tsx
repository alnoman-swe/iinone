import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { statusOf, totals } from "@/lib/invoice";
import { EMAIL_STATUSES, INVOICE_STATUSES } from "@/lib/domain";
import { getIssuer } from "@/lib/settings-server";
import { InvoiceActions } from "@/components/InvoiceActions";
import { InvoiceEditor } from "@/components/InvoiceEditor";
import { PaymentForm } from "@/components/PaymentForm";
import { Letterhead, RemitBlock } from "@/components/Letterhead";
import {
  Callout,
  fmtDate,
  fmtMoneyExact,
  STATUS_PEN,
  Tag,
} from "@/components/ui";

export const metadata = { title: "Invoice" };

/**
 * The document itself. A draft shows the editor; anything issued shows the
 * finished paper, which is what printing this page produces.
 *
 * The figures come from the same `totals()` the PDF and the server actions use,
 * so the screen, the attachment and the database cannot disagree.
 */
export default async function InvoicePage({
  params,
}: PageProps<"/cycles/[id]/invoices/[invoiceId]">) {
  const { id, invoiceId } = await params;

  const issuer = await getIssuer();
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      lines: { orderBy: { order: "asc" } },
      payments: { orderBy: { receivedAt: "asc" } },
      credits: true,
      creditNotes: { include: { lines: true } },
      emails: { orderBy: { createdAt: "desc" } },
      reminders: { orderBy: { sentAt: "asc" } },
      cycle: { include: { organization: true } },
    },
  });
  if (!invoice || invoice.cycleId !== id) notFound();

  const t = totals(invoice.lines, invoice.payments, invoice.fxRate);
  const status = statusOf(invoice, t);
  const credit = invoice.kind === "CREDIT_NOTE";
  const org = invoice.cycle.organization;
  const c = invoice.currency;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/cycles/${id}/invoices`} className="btn btn-quiet btn-sm">
            ← All invoices
          </Link>
          <Tag pen={STATUS_PEN[status] ?? "muted"}>{INVOICE_STATUSES[status]}</Tag>
          {invoice.number && <span className="num text-xs">{invoice.number}</span>}
          {invoice.credits && (
            <Link
              href={`/cycles/${id}/invoices/${invoice.credits.id}`}
              className="stamp underline"
            >
              credits {invoice.credits.number}
            </Link>
          )}
        </div>

        <InvoiceActions
          invoiceId={invoice.id}
          status={status}
          kind={invoice.kind}
          hasPayments={invoice.payments.length > 0}
          balance={t.balance}
        />
      </div>

      {status === "VOID" && (
        <Callout tone="warn" title="This document has been voided">
          {invoice.voidReason}
        </Callout>
      )}

      {invoice.creditNotes.length > 0 && (
        <Callout tone="info" title="Credited">
          {invoice.creditNotes.map((n) => (
            <Link key={n.id} href={`/cycles/${id}/invoices/${n.id}`} className="mr-3 underline">
              {n.number ?? "draft credit note"}
            </Link>
          ))}
        </Callout>
      )}

      {status === "DRAFT" ? (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">
              Draft {credit ? "credit note" : "invoice"}
            </h2>
            <p className="help">
              Nothing is numbered or chased until this is issued. Issuing assigns the number, starts
              the 30-day payment clock and freezes the exchange rate.
            </p>
          </div>
          <div className="panel-body">
            <InvoiceEditor
              invoiceId={invoice.id}
              currency={invoice.currency}
              fxBase={invoice.fxBase}
              fxRate={invoice.fxRate}
              defaultTaxRate={invoice.defaultTaxRate}
              defaultTaxLabel={invoice.defaultTaxLabel}
              title={invoice.title}
              notes={invoice.notes}
              lines={invoice.lines}
            />
          </div>
        </section>
      ) : (
        /* The issued document. Printing this page prints exactly this. */
        <article className="panel mx-auto max-w-[860px] px-10 py-10">
          <header className="flex items-start justify-between border-b-2 border-ink pb-5">
            <Letterhead issuer={issuer} />
            <div className="text-right">
              <div className="eyebrow">{credit ? "Credit note" : "Invoice"}</div>
              <div className="num text-sm">{invoice.number}</div>
              <div className="stamp mt-1">Issued {fmtDate(invoice.issueDate)}</div>
            </div>
          </header>

          <section className="mt-6 grid gap-6 sm:grid-cols-2">
            <div>
              <div className="eyebrow mb-1.5">{credit ? "Credited to" : "Billed to"}</div>
              <p className="text-base font-medium">{org.name}</p>
              <p className="mt-0.5 whitespace-pre-line text-sm text-muted">
                {org.address}
                {org.country ? `\n${org.country}` : ""}
              </p>
              {org.contactName && (
                <p className="mt-2 text-sm">
                  Attn: {org.contactName}
                  <br />
                  <span className="text-muted">{org.billingEmail || org.contactEmail}</span>
                </p>
              )}
            </div>
            <div>
              <div className="eyebrow mb-1.5">Details</div>
              <dl className="space-y-1 text-sm">
                {(
                  [
                    ["Certification file", invoice.cycle.reference],
                    [credit ? "Credit note date" : "Invoice date", fmtDate(invoice.issueDate)],
                    ...(credit
                      ? []
                      : ([["Payment due", fmtDate(invoice.dueDate)]] as [string, string][])),
                  ] as [string, string][]
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-outline-variant pb-1">
                    <dt className="text-muted">{k}</dt>
                    <dd className="num">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {invoice.title && (
            <section className="mt-6">
              <div className="eyebrow mb-1.5">For</div>
              <p className="text-sm">{invoice.title}</p>
            </section>
          )}

          <section className="mt-6">
            <table className="data w-full">
              <thead>
                <tr>
                  <th scope="col">Description</th>
                  <th scope="col" className="text-right">Qty</th>
                  <th scope="col" className="text-right">Unit</th>
                  <th scope="col" className="text-right">Tax</th>
                  <th scope="col" className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="font-sans">{l.label}</td>
                    <td className="text-right">{l.qty}</td>
                    <td className="text-right">{fmtMoneyExact(l.unit, c)}</td>
                    <td className="text-right">{l.taxRate ? `${l.taxRate}%` : "—"}</td>
                    <td className="text-right">{fmtMoneyExact(l.qty * l.unit, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted">Subtotal</span>
                <span className="num">{fmtMoneyExact(t.subtotal, c)}</span>
              </div>
              {t.taxByRate.map((b) => (
                <div key={b.rate} className="flex justify-between">
                  <span className="text-muted">
                    {b.label} {b.rate}% on {fmtMoneyExact(b.base, c)}
                  </span>
                  <span className="num">{fmtMoneyExact(b.tax, c)}</span>
                </div>
              ))}
              <div className="flex justify-between border-t border-ink pt-1.5 text-base font-semibold">
                <span>Total</span>
                <span className="num">{fmtMoneyExact(t.total, c)}</span>
              </div>
              {t.paid !== 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted">Paid to date</span>
                    <span className="num">{fmtMoneyExact(t.paid, c)}</span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-surface-container-low px-3 py-2 font-semibold">
                    <span>Balance due</span>
                    <span className="num">{fmtMoneyExact(t.balance, c)}</span>
                  </div>
                </>
              )}
              {invoice.fxBase && invoice.fxBase !== c && (
                <p className="help pt-1">
                  {fmtMoneyExact(t.total, c)} = {fmtMoneyExact(t.baseTotal, invoice.fxBase)} at{" "}
                  {invoice.fxRate}, the rate frozen when this was issued.
                </p>
              )}
            </div>
          </section>

          <p className="help mt-8 border-t border-outline-variant pt-4">
            {invoice.notes ||
              (credit
                ? "This credit note has been applied to your account. No payment is due."
                : `Payment is due by ${fmtDate(invoice.dueDate)}. Please quote ${invoice.number} with your remittance.`)}
          </p>

          {!credit && <RemitBlock issuer={issuer} />}
        </article>
      )}

      {!credit && status !== "DRAFT" && (
        <section className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">Payments</h2>
          </div>
          <div className="panel-body">
            <PaymentForm
              invoiceId={invoice.id}
              currency={c}
              balance={t.balance}
              payments={invoice.payments}
              editable={status !== "VOID"}
            />
          </div>
        </section>
      )}

      {(invoice.emails.length > 0 || invoice.reminders.length > 0) && (
        <section className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">Correspondence</h2>
            <p className="help">
              Every send is recorded whether or not the transport succeeded, so this is the record
              of what the client was told and when.
            </p>
          </div>
          <div className="panel-body">
            <table className="data w-full">
              <thead>
                <tr>
                  <th scope="col">Sent</th>
                  <th scope="col">Subject</th>
                  <th scope="col">To</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {invoice.emails.map((e) => (
                  <tr key={e.id}>
                    <td className="num">{fmtDate(e.sentAt ?? e.createdAt)}</td>
                    <td className="font-sans">{e.subject}</td>
                    <td className="text-muted">{e.to}</td>
                    <td>
                      <Tag pen={STATUS_PEN[e.status] ?? "muted"}>{EMAIL_STATUSES[e.status as keyof typeof EMAIL_STATUSES] ?? e.status}</Tag>
                      {e.error && <p className="stamp mt-0.5 whitespace-normal">{e.error}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
