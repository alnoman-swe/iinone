import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { invoiceRows } from "@/lib/invoicing-server";
import { INVOICE_STATUSES } from "@iinone/core/domain";
import { isLive, receivables } from "@iinone/core/invoice";
import { InvoiceCreate } from "@/components/InvoiceCreate";
import { Callout, Empty, fmtDate, fmtMoneyExact, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Invoices" };

export default async function CycleInvoicesPage({ params }: PageProps<"/cycles/[id]/invoices">) {
  const { id } = await params;

  const [cycle, rows] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: { proposals: { where: { status: "ACCEPTED" }, take: 1 } },
    }),
    invoiceRows({ cycleId: id }),
  ]);
  if (!cycle) notFound();

  // Issued only: a draft has not been billed, so it is not yet money. The
  // figures go through `receivables()` rather than being summed here, so the
  // credit-note double-count it guards against cannot come back on this screen.
  const live = rows.filter((r) => isLive(r.status));
  const overdue = live.filter((r) => r.status === "OVERDUE");
  const money = receivables(
    live.map((r) => ({
      kind: r.invoice.kind,
      total: r.totals.total,
      paid: r.totals.paid,
      balance: r.totals.balance,
      overdue: r.status === "OVERDUE",
    })),
  );
  const currency = rows[0]?.invoice.currency ?? "USD";

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <p className="stamp">
          {rows.length === 0
            ? "Nothing billed on this cycle yet"
            : `${rows.length} document${rows.length === 1 ? "" : "s"} on this cycle`}
        </p>
        <InvoiceCreate cycleId={id} canGenerate={cycle.proposals.length > 0} />
      </div>

      {overdue.length > 0 && (
        <Callout tone="danger" title={`${overdue.length} invoice(s) overdue`}>
          {fmtMoneyExact(
            overdue.reduce((n, r) => n + r.totals.balance, 0),
            currency,
          )}{" "}
          outstanding, the oldest {Math.max(...overdue.map((r) => r.daysLate))} days past due. This
          never blocks a certification decision — it is a commercial matter only.
        </Callout>
      )}

      {rows.length > 0 && (
        <StatRow>
          <Stat label="Billed" value={fmtMoneyExact(money.billed, currency)} note="Issued, excluding voided" />
          <Stat
            label="Settled"
            value={fmtMoneyExact(money.settled, currency)}
            note="Payments and credits applied"
          />
          <Stat
            label="Outstanding"
            value={fmtMoneyExact(money.outstanding, currency)}
            note="Still to come in"
          />
          <Stat
            label="Overdue"
            value={String(overdue.length)}
            note="Past their due date"
            tone={overdue.length > 0 ? "alert" : undefined}
          />
        </StatRow>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Invoices &amp; credit notes</h2>
        </div>

        {rows.length === 0 ? (
          <Empty>
            Accepting a proposal drafts one invoice per year of the agreed fee schedule, so the
            figures can never drift from the calculation behind them. You can also raise an ad-hoc
            invoice for anything outside the programme.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data w-full">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">For</th>
                  <th scope="col">Issued</th>
                  <th scope="col">Due</th>
                  <th scope="col" className="text-right">Total</th>
                  <th scope="col" className="text-right">Outstanding</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ invoice, totals: t, status, daysLate }) => (
                  <tr key={invoice.id}>
                    <td>
                      <Link className="num underline" href={`/cycles/${id}/invoices/${invoice.id}`}>
                        {invoice.number ?? "Draft"}
                      </Link>
                      {invoice.kind === "CREDIT_NOTE" && (
                        <span className="stamp ml-2">credit note</span>
                      )}
                    </td>
                    <td className="font-sans">{invoice.title || "—"}</td>
                    <td className="num">{fmtDate(invoice.issueDate)}</td>
                    <td className="num">{fmtDate(invoice.dueDate)}</td>
                    <td className="num text-right">{fmtMoneyExact(t.total, invoice.currency)}</td>
                    <td className="num text-right">
                      {t.balance > 0 ? fmtMoneyExact(t.balance, invoice.currency) : "—"}
                    </td>
                    <td>
                      <Tag pen={STATUS_PEN[status] ?? "muted"}>
                        {INVOICE_STATUSES[status]}
                        {status === "OVERDUE" ? ` · ${daysLate}d` : ""}
                      </Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
