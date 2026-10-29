import Link from "next/link";
import { notFound } from "next/navigation";
import { Certificate, ClipboardText, DownloadSimple, FileText, ShieldCheck } from "@/components/icons";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { APPLICATION_KEY } from "@/lib/workflow";
import { AUDIT_TYPES, CERTIFICATE_STATUSES } from "@iinone/core/domain";
import { Empty, fmtDate, fmtSize, Tag } from "@/components/ui";
import { DeleteFile, FileUpload } from "@/components/PortalForms";

export const metadata = { title: "Documents" };

const CATEGORY: Record<string, string> = {
  MS_DOCS: "Management system documentation",
  EVIDENCE: "Finding evidence",
  OTHER: "Other",
};

/**
 * Both directions of paper. What we have issued to the client — certificate,
 * their own application, the audit reports — and what they have sent us:
 * stage 1 documentation and the evidence behind their finding responses.
 */
export default async function PortalDocuments({
  params,
  searchParams,
}: PageProps<"/portal/[cycleId]/documents">) {
  const { cycleId } = await params;
  const { finding } = await searchParams;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;
  const cert = cycle.certificate;

  const files = await prisma.clientFile.findMany({
    where: { cycleId },
    select: { id: true, name: true, size: true, category: true, findingId: true, note: true, uploadedById: true, uploadedByName: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  const findings = cycle.auditEvents.flatMap((a) => a.findings);
  const refOf = new Map(findings.map((f) => [f.id, f.reference]));
  const auditOf = new Map(cycle.auditEvents.map((a) => [a.id, a]));

  // Only signed-off records leave the building; a draft report is our working.
  const application = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY && f.submittedAt);
  const reports = cycle.forms.filter((f) => f.templateKey !== APPLICATION_KEY && f.submittedAt && auditOf.has(f.scope));

  const issued: { href: string; icon: typeof FileText; title: string; meta: string }[] = [
    ...(application
      ? [{ href: `/portal/${cycle.id}/application`, icon: ClipboardText, title: "Application for certification", meta: `Submitted ${fmtDate(application.submittedAt)}` }]
      : []),
    ...reports.map((r) => {
      const audit = auditOf.get(r.scope)!;
      return {
        href: `/portal/${cycle.id}/documents/${r.id}`,
        icon: ShieldCheck,
        title: `Audit report, ${AUDIT_TYPES[audit.type as keyof typeof AUDIT_TYPES] ?? audit.type}`,
        meta: `Signed off ${fmtDate(r.submittedAt)}`,
      };
    }),
  ];

  return (
    <div className="space-y-6">
      {cert && (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="panel-title">Certificate</h2>
            <div className="flex items-center gap-3">
              <Tag pen={cert.status === "ACTIVE" ? "green" : "red"}>
                {CERTIFICATE_STATUSES[cert.status as keyof typeof CERTIFICATE_STATUSES] ?? cert.status}
              </Tag>
              <Link href={`/portal/${cycle.id}/documents/certificate`} className="btn btn-sm">
                View &amp; download
              </Link>
            </div>
          </div>
          <div className="panel-body flex flex-wrap items-start gap-6">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brass-100 text-brass-700">
              <Certificate size={22} aria-hidden />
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
          <h2 className="panel-title">From us</h2>
          <span className="stamp">Reports and records issued to you</span>
        </div>
        {issued.length === 0 && cycle.documents.length === 0 ? (
          <Empty>Nothing issued yet. Your submitted application and audit reports appear here once signed off.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">
            {issued.map(({ href, icon: Icon, title, meta }) => (
              <li key={href}>
                <Link href={href} className="flex items-center gap-3 px-6 py-3.5 transition-colors hover:bg-surface-container-low">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-wash text-primary">
                    <Icon size={17} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{title}</span>
                    <span className="block text-xs text-muted">{meta}</span>
                  </span>
                  <span className="text-sm font-semibold text-primary">Read</span>
                </Link>
              </li>
            ))}
            {cycle.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-6 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-variant text-muted">
                  <FileText size={17} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.title}</span>
                  <span className="block text-xs text-muted">
                    Version {d.version}, issued {fmtDate(d.createdAt)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" id="upload">
        <div className="panel-head">
          <h2 className="panel-title">Send us files</h2>
          <span className="stamp">Your auditor sees them straight away</span>
        </div>
        <FileUpload
          cycleId={cycle.id}
          findings={findings
            .filter((f) => f.status !== "CLOSED")
            .map((f) => ({ id: f.id, reference: f.reference, description: f.description }))}
          preselect={typeof finding === "string" && refOf.has(finding) ? finding : ""}
        />

        {files.length > 0 && (
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">
            {files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-6 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-variant text-muted">
                  <FileText size={17} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="block text-xs text-muted">
                    {f.findingId ? `Evidence for ${refOf.get(f.findingId) ?? "a finding"}` : CATEGORY[f.category] ?? f.category}
                    {", "}
                    {fmtSize(f.size)}, {f.uploadedByName || "you"}, {fmtDate(f.createdAt)}
                  </span>
                  {f.note && <span className="mt-0.5 block text-xs">{f.note}</span>}
                </span>
                <a href={`/api/files/${f.id}`} className="btn btn-quiet btn-sm" aria-label={`Download ${f.name}`}>
                  <DownloadSimple size={14} aria-hidden />
                </a>
                {f.uploadedById === actor.id && <DeleteFile id={f.id} name={f.name} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
