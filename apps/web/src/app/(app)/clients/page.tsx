import Link from "next/link";

import { prisma } from "@/lib/db";
import { STATES, type State } from "@/lib/domain";
import { totals, statusOf } from "@/lib/invoice";
import { ClientSheet } from "@/components/ClientForms";
import { Empty, fmtDate, fmtMoney, PageHeader, Stat, StatRow, Tag } from "@/components/ui";

export const metadata = { title: "Clients" };

/**
 * The client register.
 *
 * The certification register lists *files*; this lists *organisations*. They are
 * not the same thing and conflating them is what makes a CRM lose track of a
 * client between their first certificate expiring and the next one being sold —
 * a client with no live cycle still has contacts, sites, invoices and a history.
 */
export default async function ClientsPage() {
  const clients = await prisma.organization.findMany({
    orderBy: { name: "asc" },
    include: {
      sites: { select: { employees: true } },
      cycles: {
        select: { id: true, reference: true, state: true, estimatedValue: true, expiryDate: true },
        orderBy: { createdAt: "desc" },
      },
      appointments: {
        where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: new Date() } },
        orderBy: { start: "asc" },
        take: 1,
        select: { start: true, title: true },
      },
    },
  });

  const invoices = await prisma.invoice.findMany({
    where: { kind: "INVOICE", status: "ISSUED" },
    include: { lines: true, payments: true, cycle: { select: { organizationId: true } } },
  });

  // Money outstanding, per client, from the same statusOf() the ledger uses —
  // so this column can never disagree with the receivables register.
  const owed = new Map<string, number>();
  const now = new Date();
  for (const inv of invoices) {
    const t = totals(inv.lines, inv.payments, inv.fxRate);
    if (!["ISSUED", "OVERDUE", "PART_PAID"].includes(statusOf(inv, t, now))) continue;
    const key = inv.cycle.organizationId;
    owed.set(key, (owed.get(key) ?? 0) + t.balance);
  }

  const rows = clients.map((c) => {
    const live = c.cycles.find((cy) => !["WITHDRAWN", "REFUSED"].includes(cy.state)) ?? c.cycles[0];
    return {
      client: c,
      live,
      employees: c.sites.reduce((n, s) => n + s.employees, 0),
      value: c.cycles.reduce((n, cy) => n + cy.estimatedValue, 0),
      balance: owed.get(c.id) ?? 0,
      next: c.appointments[0] ?? null,
    };
  });

  const certified = rows.filter((r) => r.client.cycles.some((c) => c.state === "CERTIFIED")).length;
  const owing = rows.filter((r) => r.balance > 0.005).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Client register"
        title={`${clients.length} client${clients.length === 1 ? "" : "s"} on the books`}
        lead="Every organisation this certification body deals with, whether or not they hold a live certificate. Contacts, sites, certifications, money and appointments all hang off one record."
        actions={<ClientSheet />}
      />

      <StatRow>
        <Stat label="Clients" value={String(clients.length)} note="Organisations on file" />
        <Stat label="Certified" value={String(certified)} note="Holding a live certificate" />
        <Stat
          label="Owing money"
          value={String(owing)}
          note="Issued and unsettled"
          tone={owing > 0 ? "alert" : undefined}
        />
        <Stat
          label="Employees covered"
          value={String(rows.reduce((n, r) => n + r.employees, 0))}
          note="Across every site on file"
        />
      </StatRow>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">All clients</h2>
          <span className="stamp">Alphabetical</span>
        </div>

        {clients.length === 0 ? (
          <Empty>
            No clients yet. Add one by hand, or share the public enquiry link and let the first one
            arrive on its own.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Contact</th>
                  <th scope="col" className="text-right">Sites</th>
                  <th scope="col" className="text-right">People</th>
                  <th scope="col">Position</th>
                  <th scope="col">Next appointment</th>
                  <th scope="col" className="text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ client: c, live, employees, balance, next }) => (
                  <tr key={c.id}>
                    <td>
                      <Link
                        href={`/clients/${c.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.name}
                      </Link>
                      <div className="stamp">{c.sector || c.country || "—"}</div>
                    </td>
                    <td className="text-on-surface-variant">
                      {c.contactName || "—"}
                      {c.contactEmail && <div className="stamp">{c.contactEmail}</div>}
                    </td>
                    <td className="num text-right">{c.sites.length}</td>
                    <td className="num text-right">{employees}</td>
                    <td>
                      {live ? (
                        <Tag pen={live.state === "CERTIFIED" ? "green" : "blue"}>
                          {STATES[live.state as State] ?? live.state}
                        </Tag>
                      ) : (
                        <span className="text-outline">No certification</span>
                      )}
                    </td>
                    <td className="text-on-surface-variant">
                      {next ? (
                        <>
                          {fmtDate(next.start)}
                          <div className="stamp">{next.title}</div>
                        </>
                      ) : (
                        <span className="text-outline">—</span>
                      )}
                    </td>
                    <td
                      className={`text-right font-medium ${balance > 0.005 ? "text-error" : "text-outline"}`}
                    >
                      {balance > 0.005 ? fmtMoney(balance, c.baseCurrency) : "—"}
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
