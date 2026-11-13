import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";
import { DownloadSimple } from "@/components/icons";

import { requireClientCycle } from "@/lib/portal-server";
import { daysOverdue, isLive, statusOf, totals } from "@iinone/core/invoice";
import { Empty, fmtDate, fmtMoneyExact, Stat, StatRow, Tag, type Pen } from "@/components/ui";
import { todayIn } from "@iinone/core/timezone";

export const metadata = { title: "Invoices" };

const STATUS_LABEL: Record<string, string> = {
  ISSUED: "Due",
  OVERDUE: "Overdue",
  PART_PAID: "Part paid",
  PAID: "Paid",
  VOID: "Cancelled",
};

const STATUS_TONE: Record<string, Pen> = {
  ISSUED: "blue",
  OVERDUE: "red",
  PART_PAID: "amber",
  PAID: "green",
  VOID: "muted",
};

/**
 * A client sees issued documents only. Drafts are the certification body's
 * internal working and must never appear here.
 */
export default async function PortalInvoices({ params }: PageProps<"/portal/[cycleId]/invoices"> ) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();

  const { rows, slug } = await api<Data<PortalService["invoiceList"]>>(`/portal/cycles/${cycleId}/invoices`);

  const now = new Date();
  // Overdue is a calendar question, settled at the office's midnight.
  const today = todayIn(loaded.actor.bodyZone);
  const documents = rows
    .map((inv) => {
      const t = totals(inv.lines, inv.payments, inv.fxRate);
      const intent = inv.intents[0];
      const payToken =
        intent && (!intent.expiresAt || intent.expiresAt > now) && t.balance > 0 ? intent.token : null;
      return { inv, t, status: statusOf(inv, t, today), payToken };
    })
    .filter((d) => isLive(d.status));
  const payable = documents.some((d) => d.payToken);

  const outstanding = documents.reduce((sum, d) => sum + (d.status === "PAID" ? 0 : d.t.balance), 0);
  const overdue = documents.filter((d) => d.status === "OVERDUE");
  const currency = documents[0]?.inv.currency ?? "USD";

  return (
    <div className="space-y-6">
      {documents.length > 0 && (
      <StatRow>
        <Stat
          label="Outstanding"
          value={fmtMoneyExact(outstanding, currency)}
          tone={outstanding > 0 ? "alert" : undefined}
          note={outstanding > 0 ? "Across all open documents" : "Nothing owed"}
        />
        <Stat
          label="Overdue"
          value={overdue.length}
          tone={overdue.length > 0 ? "alert" : undefined}
          note={
            overdue.length
              ? `Oldest ${Math.max(...overdue.map((d) => daysOverdue(d.inv.dueDate, today)))} days`
              : "Nothing past its due date"
          }
        />
        <Stat label="Documents" value={documents.length} note="Invoices and credit notes" />
      </StatRow>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Invoices</h2>
          <span className="stamp">
            {payable ? "Pay online, or by transfer using the details on the invoice" : "Contact us to arrange payment"}
          </span>
        </div>

        {documents.length === 0 ? (
          <Empty>Nothing has been invoiced yet. Fees are raised once you accept a proposal.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {documents.map(({ inv, t, status, payToken }) => (
              <li key={inv.id} className="px-6 py-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="num shrink-0 text-xs text-muted">{inv.number}</span>
                  <span className="min-w-0 flex-1 text-sm font-medium">
                    {inv.title || (inv.kind === "CREDIT_NOTE" ? "Credit note" : "Certification fees")}
                  </span>
                  <Tag pen={STATUS_TONE[status] ?? "muted"}>{STATUS_LABEL[status] ?? status}</Tag>
                  <a
                    href={`/api/invoices/${inv.id}/pdf`}
                    className="btn btn-quiet btn-sm"
                    aria-label={`Download invoice ${inv.number} as PDF`}
                  >
                    <DownloadSimple size={14} aria-hidden />
                    PDF
                  </a>
                  {payToken && (
                    <a href={`/${slug}/pay/${payToken}`} className="btn btn-sm">
                      Pay {fmtMoneyExact(t.balance, inv.currency)}
                      <span className="sr-only"> for invoice {inv.number}</span>
                    </a>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs text-muted">
                  <span>Issued {fmtDate(inv.issueDate)}</span>
                  <span
                    className={
                      status === "OVERDUE" ? "font-semibold text-pen-red" : undefined
                    }
                  >
                    Due {fmtDate(inv.dueDate)}
                    {status === "OVERDUE" && ` — ${daysOverdue(inv.dueDate, today)} days late`}
                  </span>
                  <span className="num ml-auto text-sm text-ink">
                    {fmtMoneyExact(t.total, inv.currency)}
                  </span>
                  {t.balance !== t.total && (
                    <span className="num text-sm">
                      {fmtMoneyExact(t.balance, inv.currency)} outstanding
                    </span>
                  )}
                </div>

                <ul className="mt-3 space-y-1 border-t border-outline-variant pt-3">
                  {inv.lines.map((l) => (
                    <li key={l.id} className="flex gap-4 text-xs">
                      <span className="min-w-0 flex-1 text-muted">{l.label}</span>
                      <span className="num shrink-0">{fmtMoneyExact(l.qty * l.unit, inv.currency)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
