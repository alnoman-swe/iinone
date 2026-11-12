import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { programmeOf } from "@iinone/core/schedule";
import { CertificateDoc } from "@/components/CertificateDoc";
import { CertificateSummary } from "@/components/CertificateSummary";
import { Empty, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Certificate" };

const DUE_LABEL = { OVERDUE: "Overdue", DUE_SOON: "Due soon", SCHEDULED: "Scheduled" } as const;

const when = (days: number) =>
  days < 0 ? `${Math.abs(days)} days overdue` : days === 0 ? "due today" : `in ${days} days`;

export default async function CertificatePage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const { issuer, cycle, verifyUrl } = await api<Data<CyclesService["certificate"]>>(`/cycles/${id}/certificate`);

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

  // Only a certificate in force has a programme to keep.
  const due =
    cert.status === "ACTIVE"
      ? programmeOf({ decisionDate: cert.issueDate, expiryDate: cert.expiryDate, auditEvents: cycle.auditEvents })
      : [];

  return (
    <div className="space-y-6">
      <CertificateSummary cert={cert} verifyUrl={verifyUrl} />

      <CertificateDoc
        issuer={issuer}
        cert={cert}
        organization={cycle.organization}
        sites={cycle.organization.sites.filter((s) => !s.temporary)}
        signatory={cycle.reviews[0]?.reviewer.name}
        verifyUrl={verifyUrl}
      />

      {due.length > 0 && (
        <section className="no-print panel mx-auto max-w-275">
          <div className="panel-head">
            <h2 className="panel-title">What keeps it in force</h2>
            <span className="stamp">Derived from the decision date</span>
          </div>
          <ol className="divide-y divide-outline-variant">
            {due.map((item) => (
              <li key={`${item.type}-${item.label}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-ink">{item.label}</div>
                  <div className="stamp whitespace-normal">{item.rule}</div>
                </div>
                <div className="text-right">
                  <div className="num text-sm text-ink">{fmtDate(item.dueDate)}</div>
                  <div className={`text-xs ${item.status === "OVERDUE" ? "text-pen-red" : "text-muted"}`}>
                    {when(item.daysRemaining)}
                  </div>
                </div>
                <Tag pen={STATUS_PEN[item.status] ?? "muted"}>{DUE_LABEL[item.status]}</Tag>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
