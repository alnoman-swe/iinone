import Link from "next/link";

import { STATES, type State } from "@iinone/core/domain";
import { api, type Data } from "@/lib/api";
import type { ClientsService } from "api/clients/clients.service";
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
  const rows = await api<Data<ClientsService["list"]>>("/clients");
  const certified = rows.filter((r) => r.certified).length;
  const owing = rows.filter((r) => r.balance > 0.005).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Client register"
        title={`${rows.length} client${rows.length === 1 ? "" : "s"} on the books`}
        lead="Every organisation this certification body deals with, whether or not they hold a live certificate. Contacts, sites, certifications, money and appointments all hang off one record."
        actions={<ClientSheet />}
      />

      <StatRow>
        <Stat label="Clients" value={String(rows.length)} note="Organisations on file" />
        <Stat label="Certified" value={String(certified)} note="Holding a live certificate" />
        <Stat
          label="Owing money"
          value={String(owing)}
          note="Issued and unsettled"
          tone={owing > 0 ? "alert" : undefined}
        />
        <Stat
          label="Employees covered"
          value={rows.reduce((n, r) => n + r.employees, 0).toLocaleString("en-GB")}
          note="Across every site on file"
        />
      </StatRow>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">All clients</h2>
          <span className="stamp">Alphabetical</span>
        </div>

        {rows.length === 0 ? (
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
                {rows.map((c) => (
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
                    <td className="num text-right">{c.sites}</td>
                    <td className="num text-right">{c.employees}</td>
                    <td>
                      {c.state ? (
                        <Tag pen={c.state === "CERTIFIED" ? "green" : "blue"}>
                          {STATES[c.state as State] ?? c.state}
                        </Tag>
                      ) : (
                        <span className="text-outline">No certification</span>
                      )}
                    </td>
                    <td className="text-on-surface-variant">
                      {c.next ? (
                        <>
                          {fmtDate(c.next.start)}
                          <div className="stamp">{c.next.title}</div>
                        </>
                      ) : (
                        <span className="text-outline">—</span>
                      )}
                    </td>
                    <td
                      className={`text-right font-medium ${c.balance > 0.005 ? "text-error" : "text-outline"}`}
                    >
                      {c.balance > 0.005 ? fmtMoney(c.balance, c.baseCurrency) : "—"}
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
