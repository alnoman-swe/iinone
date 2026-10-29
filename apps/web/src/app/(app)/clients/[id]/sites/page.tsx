import { prisma } from "@/lib/db";
import { sitesLocked } from "@/lib/portal";
import { ClientSites } from "@/components/ClientForms";

export const metadata = { title: "Client sites" };

/**
 * Sites belong to the client, not to one file — and their headcount is an input
 * to the duration calculation on every cycle the client holds, which is why an
 * approved audit programme freezes them.
 */
export default async function ClientSitesPage({ params }: PageProps<"/clients/[id]/sites">) {
  const { id } = await params;

  const [sites, aprs] = await Promise.all([
    prisma.site.findMany({
      where: { organizationId: id },
      orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }],
    }),
    prisma.apr.findMany({
      where: { cycle: { organizationId: id } },
      select: { status: true },
    }),
  ]);

  const locked = sitesLocked(aprs)
    ? "An audit programme has been approved against this client, so the site list and headcount are frozen. Raising a new APR version is what re-opens them."
    : null;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Sites</h2>
        <span className="stamp">
          {sites.reduce((n, s) => n + s.employees, 0)} employees across {sites.length}
        </span>
      </div>
      <p className="px-6 pb-4 pt-1 max-w-prose text-sm leading-relaxed text-muted">
        Head office plus every satellite. The count and the headcount decide how many audit days the
        certification needs and which sites get sampled, so an inaccurate list is a mispriced quote.
      </p>
      <ClientSites
        organizationId={id}
        locked={locked}
        sites={sites.map((s) => ({
          id: s.id,
          name: s.name,
          address: s.address,
          employees: s.employees,
          processes: s.processes,
          isHeadOffice: s.isHeadOffice,
          temporary: s.temporary,
        }))}
      />
    </section>
  );
}
