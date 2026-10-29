import { notFound } from "next/navigation";

import { requireClientCycle } from "@/lib/portal-server";
import { sitesLocked } from "@iinone/core/portal";
import { ContactForm, SiteEditor } from "@/components/PortalForms";

export const metadata = { title: "Your organisation" };

export default async function PortalOrganisation({
  params,
}: PageProps<"/portal/[cycleId]/organisation">) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const locked = sitesLocked(cycle.aprs)
    ? "Sites are locked because your audit programme is approved: these figures set your audit days. To add or change a site, contact us and we will update the programme."
    : null;

  return (
    <div className="space-y-6">
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Sites</h2>
          <span className="stamp">
            {cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees across{" "}
            {cycle.organization.sites.length}
          </span>
        </div>
        <p className="px-6 pt-4 text-sm text-muted">
          Headcount and site count set how many audit days your certification needs, so keeping
          them accurate keeps your quote accurate.
        </p>
        <SiteEditor
          locked={locked}
          sites={cycle.organization.sites.map((s) => ({
            id: s.id,
            name: s.name,
            address: s.address,
            employees: s.employees,
            processes: s.processes,
            isHeadOffice: s.isHeadOffice,
          }))}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Contact details</h2>
          <span className="stamp">Who we contact about this certification</span>
        </div>
        <ContactForm organization={cycle.organization} />
      </section>
    </div>
  );
}
