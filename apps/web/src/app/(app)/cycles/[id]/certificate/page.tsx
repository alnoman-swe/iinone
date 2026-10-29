import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { CERTIFICATE_STATUSES } from "@iinone/core/domain";
import { programme } from "@/lib/schedule";
import { getIssuer } from "@/lib/settings-server";
import { CertificateDoc } from "@/components/CertificateDoc";
import { PrintButton } from "@/components/PrintButton";
import { Empty, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Certificate" };

export default async function CertificatePage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const issuer = await getIssuer();
  const cycle = await prisma.certificationCycle.findUnique({
    where: { id },
    include: {
      organization: { include: { sites: true } },
      certificate: true,
      auditEvents: true,
      reviews: { where: { type: "DECISION" }, include: { reviewer: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!cycle) notFound();

  const cert = cycle.certificate;
  if (!cert) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Certificate</h2>
          <span className="stamp">Issued on the certification decision</span>
        </div>
        <Empty>
          No certificate yet. It is generated automatically when the decision maker grants
          certification, numbered from the register.
        </Empty>
      </section>
    );
  }

  const stage2 = cycle.auditEvents.find((a) => a.type === "STAGE2");
  const due = programme(cert.issueDate, { anchor: stage2?.actualEnd ?? undefined });
  const sites = cycle.organization.sites.filter((s) => !s.temporary);

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Tag pen={STATUS_PEN[cert.status] ?? "muted"}>
            {CERTIFICATE_STATUSES[cert.status as keyof typeof CERTIFICATE_STATUSES] ?? cert.status}
          </Tag>
          <span className="stamp">
            {cert.number} · issue {cert.version}
          </span>
        </div>
        <PrintButton />
      </div>

      <CertificateDoc
        issuer={issuer}
        cert={cert}
        organization={cycle.organization}
        sites={sites}
        signatory={cycle.reviews[0]?.reviewer.name}
      />

      <section className="no-print panel mx-auto max-w-[860px]">
        <div className="panel-head">
          <h2 className="panel-title">Surveillance programme</h2>
          <span className="stamp">Derived from the decision date</span>
        </div>
        <table className="data">
          <thead>
            <tr>
              <th scope="col">Activity</th>
              <th scope="col">Due</th>
              <th scope="col" className="text-right">Days remaining</th>
              <th scope="col">Basis</th>
            </tr>
          </thead>
          <tbody>
            {due.map((item, i) => (
              <tr key={i}>
                <td className="font-sans">{item.label}</td>
                <td>{fmtDate(item.dueDate)}</td>
                <td className={`text-right ${item.status === "OVERDUE" ? "text-pen-red" : ""}`}>
                  {item.daysRemaining}
                </td>
                <td className="font-sans text-xs text-muted">{item.rule}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
