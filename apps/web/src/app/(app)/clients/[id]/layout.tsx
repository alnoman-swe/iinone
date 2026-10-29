import { notFound } from "next/navigation";
import { Envelope, Phone } from "@/components/icons";

import { prisma } from "@/lib/db";
import { STATES, type State } from "@iinone/core/domain";
import { OpenCycle } from "@/components/ClientForms";
import { ClientTabs } from "@/components/ClientTabs";
import { Breadcrumb, fmtDate, Tag } from "@/components/ui";

/**
 * One client's file. Same furniture as a certification record — trail, header
 * block, ruled tabs — because a registrar should not have to learn two ways of
 * reading a record in the same product.
 */
export default async function ClientLayout({ children, params }: LayoutProps<"/clients/[id]">) {
  const { id } = await params;

  const client = await prisma.organization.findUnique({
    where: { id },
    include: {
      sites: { select: { id: true, employees: true } },
      cycles: {
        orderBy: { createdAt: "desc" },
        select: { id: true, state: true, expiryDate: true, certificate: { select: { status: true } } },
      },
      appointments: {
        where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: new Date() } },
        select: { id: true },
      },
    },
  });
  if (!client) notFound();

  const live = client.cycles.find((c) => !["WITHDRAWN", "REFUSED"].includes(c.state));
  const certificate = client.cycles.find((c) => c.certificate?.status === "ACTIVE");
  const employees = client.sites.reduce((n, s) => n + s.employees, 0);

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ href: "/clients", label: "Clients" }, { label: client.name }]} />

      <header className="rounded-2xl border border-outline-variant bg-surface-container px-6 py-6 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {live ? (
                <Tag pen={live.state === "CERTIFIED" ? "green" : "blue"}>
                  {STATES[live.state as State] ?? live.state}
                </Tag>
              ) : (
                <Tag>No live certification</Tag>
              )}
              {client.sector && <span className="stamp">{client.sector}</span>}
              {client.naceCode && <span className="stamp">NACE {client.naceCode}</span>}
            </div>
            <h1 className="page-title mt-2.5">{client.name}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-on-surface-variant">
              {client.country && <span>{client.country}</span>}
              {client.contactName && <span>{client.contactName}</span>}
              {client.contactEmail && (
                <a
                  href={`mailto:${client.contactEmail}`}
                  className="inline-flex items-center gap-1.5 hover:underline"
                >
                  <Envelope size={13} aria-hidden />
                  {client.contactEmail}
                </a>
              )}
              {client.contactPhone && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone size={13} aria-hidden />
                  {client.contactPhone}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-col items-end gap-3">
            <OpenCycle organizationId={client.id} />
            <dl className="flex gap-2.5">
              {(
                [
                  ["Sites", String(client.sites.length)],
                  ["People", String(employees)],
                  ["Certificate to", fmtDate(certificate?.expiryDate)],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-lg border border-outline-variant bg-surface px-4 py-3">
                  <dt className="eyebrow">{label}</dt>
                  <dd className="num mt-1 text-sm font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </header>

      <ClientTabs
        id={client.id}
        counts={{
          "/cycles": client.cycles.length,
          "/sites": client.sites.length,
          "/appointments": client.appointments.length,
        }}
      />

      {children}
    </div>
  );
}
