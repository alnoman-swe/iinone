import { notFound } from "next/navigation";
import { Award, FileText } from "lucide-react";

import { requireClientCycle } from "@/lib/portal-server";
import { CERTIFICATE_STATUSES } from "@/lib/domain";
import { Empty, fmtDate, Tag } from "@/components/ui";

export const metadata = { title: "Documents" };

export default async function PortalDocuments({ params }: PageProps<"/portal/[cycleId]/documents"> ) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;
  const cert = cycle.certificate;

  return (
    <div className="space-y-6">
      {cert && (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="panel-title">Certificate</h2>
            <Tag pen={cert.status === "ACTIVE" ? "green" : "red"}>
              {CERTIFICATE_STATUSES[cert.status as keyof typeof CERTIFICATE_STATUSES] ?? cert.status}
            </Tag>
          </div>
          <div className="panel-body flex flex-wrap items-start gap-6">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brass-100 text-brass-700">
              <Award size={22} strokeWidth={1.75} aria-hidden />
            </span>
            <dl className="grid flex-1 gap-4 sm:grid-cols-3">
              <div>
                <dt className="eyebrow mb-1">Number</dt>
                <dd className="num text-sm">{cert.number}</dd>
              </div>
              <div>
                <dt className="eyebrow mb-1">Issued</dt>
                <dd className="text-sm">{fmtDate(cert.issueDate)}</dd>
              </div>
              <div>
                <dt className="eyebrow mb-1">Valid until</dt>
                <dd className="text-sm">{fmtDate(cert.expiryDate)}</dd>
              </div>
              <div className="sm:col-span-3">
                <dt className="eyebrow mb-1">Scope</dt>
                <dd className="text-sm leading-relaxed">{cert.scope}</dd>
              </div>
            </dl>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Documents</h2>
          <span className="stamp">Issued to you, newest first</span>
        </div>
        {cycle.documents.length === 0 ? (
          <Empty>
            Nothing issued yet. Audit reports and certificates appear here as they are released.
          </Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cycle.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-6 py-3.5">
                <FileText size={15} className="shrink-0 text-faint" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm">{d.title}</span>
                <span className="stamp shrink-0">v{d.version}</span>
                <span className="num shrink-0 text-xs text-muted">{fmtDate(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
