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
    ? "Sites are locked because your audit programme is approved. Contact us to change them."
    : null;

  return (
    <div className="space-y-6">
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Sites</h2>
          <span className="stamp">
            {cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees
          </span>
        </div>
        <p className="px-5 pb-1 text-sm text-muted sm:px-6">Headcount sets your audit days, so keep it accurate.</p>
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
        </div>
        <ContactForm organization={cycle.organization} />
      </section>
    </div>
  );
}
