import Link from "next/link";

import { prisma } from "@/lib/db";
import { statusOf, totals } from "@iinone/core/invoice";
import { INVOICE_KINDS } from "@iinone/core/domain";
import { Empty, fmtDate, fmtMoneyExact, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Client billing" };

/**
 * Every invoice this client has, across every file they hold. The register
 * lists money by cycle; a finance conversation is had by client, and reconciling
 * two files by hand is how a payment gets chased that already arrived.
 */
export default async function ClientBilling({ params }: PageProps<"/clients/[id]/billing">) {
  const { id } = await params;

  const [client, invoices] = await Promise.all([
    prisma.organization.findUnique({ where: { id }, select: { baseCurrency: true } }),
    prisma.invoice.findMany({
      where: { cycle: { organizationId: id } },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      include: { lines: true, payments: true, cycle: { select: { id: true, reference: true } } },
    }),
  ]);

  const now = new Date();
  const rows = invoices.map((inv) => {
    const t = totals(inv.lines, inv.payments, inv.fxRate);
    return { inv, t, status: statusOf(inv, t, now) };
  });

  const outstanding = rows
    .filter((r) => ["ISSUED", "OVERDUE", "PART_PAID"].includes(r.status))
    .reduce((n, r) => n + r.t.balance, 0);
  const overdue = rows.filter((r) => r.status === "OVERDUE");
  const paid = rows.filter((r) => r.status === "PAID").reduce((n, r) => n + r.t.total, 0);
  const currency = client?.baseCurrency ?? "USD";

  return (
    <div className="space-y-6">
      <StatRow>
        <Stat label="Outstanding" value={fmtMoneyExact(outstanding, currency)} note="Issued and unsettled" />
        <Stat
          label="Overdue"
          value={String(overdue.length)}
          note={fmtMoneyExact(overdue.reduce((n, r) => n + r.t.balance, 0), currency)}
          tone={overdue.length > 0 ? "alert" : undefined}
        />
        <Stat label="Settled" value={fmtMoneyExact(paid, currency)} note="Paid in full" />
        <Stat label="Documents" value={String(rows.length)} note="Invoices and credit notes" />
      </StatRow>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Billing history</h2>
          <span className="stamp">Across every certification</span>
        </div>

        {rows.length === 0 ? (
          <Empty>
            Nothing billed yet. Invoices are drafted automatically when this client accepts a
            proposal.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Number</th>
                  <th scope="col">File</th>
                  <th scope="col">Title</th>
                  <th scope="col">Issued</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="text-right">Total</th>
                  <th scope="col" className="text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ inv, t, status }) => (
                  <tr key={inv.id}>
                    <td>
                      <Link
                        href={`/cycles/${inv.cycle.id}/invoices/${inv.id}`}
                        className="num font-medium text-primary hover:underline"
                      >
                        {inv.number ?? "Draft"}
                      </Link>
                      {inv.kind !== "INVOICE" && (
                        <div className="stamp">
                          {INVOICE_KINDS[inv.kind as keyof typeof INVOICE_KINDS]}
                        </div>
                      )}
                    </td>
                    <td className="num text-xs text-muted">{inv.cycle.reference}</td>
                    <td className="text-on-surface-variant">{inv.title || "—"}</td>
                    <td>{fmtDate(inv.issueDate)}</td>
                    <td>{fmtDate(inv.dueDate)}</td>
                    <td>
                      <Tag pen={STATUS_PEN[status] ?? "muted"}>{status.replace("_", " ")}</Tag>
                    </td>
                    <td className="text-right">{fmtMoneyExact(t.total, inv.currency)}</td>
                    <td
                      className={`text-right font-medium ${
                        t.balance > 0.005 ? "text-error" : "text-outline"
                      }`}
                    >
                      {t.balance > 0.005 ? fmtMoneyExact(t.balance, inv.currency) : "—"}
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
