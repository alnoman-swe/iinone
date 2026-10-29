import Link from "next/link";
import { prisma } from "@/lib/db";
import { EMAIL_KINDS, EMAIL_STATUSES } from "@iinone/core/domain";
import { ResendButton } from "@/components/ResendButton";
import {
  Breadcrumb,
  Callout,
  Empty,
  fmtDate,
  PageHeader,
  STATUS_PEN,
  Tag,
} from "@/components/ui";

export const metadata = { title: "Email outbox" };

/**
 * What the certification body has sent, and what it failed to send.
 *
 * The row is written before the transport is called, so a failure leaves
 * evidence rather than silence. With no RESEND_API_KEY every row simply stays
 * PENDING and this page shows exactly what would have gone out.
 */
export default async function OutboxPage() {
  const messages = await prisma.emailMessage.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { invoice: { select: { id: true, number: true, cycleId: true } } },
  });

  const configured = Boolean(process.env.RESEND_API_KEY);
  const failed = messages.filter((m) => m.status === "FAILED").length;

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ href: "/invoices", label: "Receivables" }, { label: "Outbox" }]} />

      <PageHeader
        eyebrow="Correspondence"
        title={`${messages.length} message${messages.length === 1 ? "" : "s"}`}
        lead="Every invoice, reminder and receipt this system has attempted to send. Recorded before the transport is called, so a failed send is visible rather than lost."
      />

      {!configured && (
        <Callout tone="info" title="No email transport is configured">
          Messages are recorded here but not delivered. Set <code className="num">RESEND_API_KEY</code>{" "}
          and <code className="num">INVOICE_FROM_EMAIL</code> to start sending.
        </Callout>
      )}

      {failed > 0 && (
        <Callout tone="danger" title={`${failed} message(s) failed to send`}>
          The reason is shown against each row. Reminders count as spent whether or not delivery
          succeeded, so a client with a broken mailbox is not chased repeatedly.
        </Callout>
      )}

      <section className="panel">
        {messages.length === 0 ? (
          <Empty>Nothing has been sent yet. Issuing an invoice and emailing it starts the trail.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data w-full">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Subject</th>
                  <th scope="col">To</th>
                  <th scope="col">Invoice</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="w-24">
                <span className="sr-only">Actions</span>
              </th>
                </tr>
              </thead>
              <tbody>
                {messages.map((m) => (
                  <tr key={m.id}>
                    <td className="num">{fmtDate(m.sentAt ?? m.createdAt)}</td>
                    <td className="font-sans">
                      {EMAIL_KINDS[m.kind as keyof typeof EMAIL_KINDS] ?? m.kind}
                    </td>
                    <td className="font-sans">{m.subject}</td>
                    <td className="text-muted">{m.to}</td>
                    <td>
                      {m.invoice ? (
                        <Link
                          className="num underline"
                          href={`/cycles/${m.invoice.cycleId}/invoices/${m.invoice.id}`}
                        >
                          {m.invoice.number ?? "draft"}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <Tag pen={STATUS_PEN[m.status] ?? "muted"}>{EMAIL_STATUSES[m.status as keyof typeof EMAIL_STATUSES] ?? m.status}</Tag>
                      {m.error && <p className="stamp mt-0.5 max-w-64 whitespace-normal">{m.error}</p>}
                    </td>
                    <td>{m.status !== "SENT" && configured && <ResendButton emailId={m.id} />}</td>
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
