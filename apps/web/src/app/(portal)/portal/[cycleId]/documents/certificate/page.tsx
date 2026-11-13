import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";

import { requireClientCycle } from "@/lib/portal-server";
import { CertificateDoc } from "@/components/CertificateDoc";
import { CertificateSummary } from "@/components/CertificateSummary";
import { BackLink, Empty } from "@/components/ui";
import { todayIn } from "@iinone/core/timezone";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Certificate" };

/**
 * The client's copy of the certificate the register issued, opened from Documents. Same component,
 * same record — `moveCycle` creates, reissues, suspends and withdraws it, and
 * `refreshCycle` revalidates this route with the rest of the portal.
 */
export default async function PortalCertificate({ params }: PageProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;
  const { bodyZone } = await currentActor();
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const cert = cycle.certificate;
  if (!cert) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Certificate</h2>
        </div>
        <Empty>
          Your certificate appears here as soon as certification is granted. You will be able to view, print
          and save it as a PDF.
        </Empty>
      </section>
    );
  }

  const { issuer, decision, verifyUrl } = await api<Data<PortalService["certificate"]>>(
    `/portal/cycles/${cycleId}/certificate`,
  );

  return (
    <div className="rise space-y-4">
      <div className="no-print">
        <BackLink href={`/portal/${cycle.id}/documents`}>All documents</BackLink>
      </div>

      <CertificateSummary cert={cert} verifyUrl={verifyUrl} printLabel="Download PDF" now={todayIn(bodyZone)} />

      <CertificateDoc
        issuer={issuer}
        cert={cert}
        organization={cycle.organization}
        sites={cycle.organization.sites.filter((s) => !s.temporary)}
        signatory={decision?.reviewer.name}
        verifyUrl={verifyUrl}
      />
    </div>
  );
}
