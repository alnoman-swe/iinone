import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { CERTIFICATE_STATUSES } from "@iinone/core/domain";
import { requireClientCycle } from "@/lib/portal-server";
import { getIssuer } from "@/lib/settings-server";
import { CertificateDoc } from "@/components/CertificateDoc";
import { PrintButton } from "@/components/PrintButton";
import { BackLink, Empty, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Certificate" };

/**
 * The client's copy of the certificate the register issued, opened from Documents. Same component,
 * same record — `moveCycle` creates, reissues, suspends and withdraws it, and
 * `refreshCycle` revalidates this route with the rest of the portal.
 */
export default async function PortalCertificate({ params }: PageProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const cert = cycle.certificate;
  if (!cert) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Certificate</h2>
          <span className="stamp">Issued on the certification decision</span>
        </div>
        <Empty>
          Your certificate appears here as soon as certification is granted. You will be able to view, print
          and save it as a PDF.
        </Empty>
      </section>
    );
  }

  const [issuer, decision] = await Promise.all([
    getIssuer(),
    prisma.review.findFirst({
      where: { cycleId, type: "DECISION" },
      include: { reviewer: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div className="rise space-y-4">
      <div className="no-print">
        <BackLink href={`/portal/${cycle.id}/documents`}>All documents</BackLink>
      </div>
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Tag pen={STATUS_PEN[cert.status] ?? "muted"}>
            {CERTIFICATE_STATUSES[cert.status as keyof typeof CERTIFICATE_STATUSES] ?? cert.status}
          </Tag>
          <span className="stamp">
            {cert.number} · issue {cert.version}
          </span>
        </div>
        <PrintButton label="Download PDF" />
      </div>

      {cert.status !== "ACTIVE" && (
        <p className="no-print rounded-xl border border-error/30 bg-error-container px-4 py-3 text-sm text-on-error-container">
          This certificate is not currently in force. Contact us about reinstating it.
        </p>
      )}

      <CertificateDoc
        issuer={issuer}
        cert={cert}
        organization={cycle.organization}
        sites={cycle.organization.sites.filter((s) => !s.temporary)}
        signatory={decision?.reviewer.name}
      />
    </div>
  );
}
