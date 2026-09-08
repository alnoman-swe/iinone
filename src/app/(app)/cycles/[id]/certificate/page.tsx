import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { CERTIFICATE_STATUSES, SCHEME_NAMES } from "@/lib/domain";
import { programme } from "@/lib/schedule";
import { getIssuer } from "@/lib/settings-server";
import { Letterhead } from "@/components/Letterhead";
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
  const schemes = cert.schemes.split(",").filter(Boolean);
  // IAF MD 1 §9.5.3 — a multi-site certificate must name the sites it covers,
  // on the certificate itself or in an annex referenced from it.
  const sites = cycle.organization.sites.filter((s) => !s.temporary);
  const multiSite = sites.length > 1;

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

      <article className="panel mx-auto max-w-[860px] px-14 py-14 font-serif">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "repeating-linear-gradient(45deg, transparent 0 14px, rgba(29,78,137,0.02) 14px 15px)",
          }}
          aria-hidden
        />
        <header className="text-center">
          <Letterhead issuer={issuer} variant="certificate" />
          <h1 className="mt-8 text-sm font-sans font-medium uppercase tracking-[0.32em] text-muted">
            Certificate of registration
          </h1>
        </header>

        <div className="mt-10 text-center">
          <p className="text-sm font-sans text-muted">This is to certify that</p>
          <p className="mt-3 text-3xl leading-tight">{cycle.organization.name}</p>
          <p className="mt-2 whitespace-pre-line text-sm text-muted">
            {cycle.organization.address}
            {cycle.organization.country ? `\n${cycle.organization.country}` : ""}
          </p>

          <p className="mx-auto mt-8 max-w-lg text-sm font-sans text-muted">
            operates a management system which has been assessed and found to conform to
          </p>
          <ul className="mt-3 space-y-1">
            {schemes.map((s) => (
              <li key={s} className="text-xl">
                {SCHEME_NAMES[s] ?? s}
              </li>
            ))}
          </ul>

          <p className="mx-auto mt-8 max-w-lg text-sm font-sans text-muted">
            for the following scope
          </p>
          <p className="mx-auto mt-2 max-w-xl text-base leading-relaxed">{cert.scope}</p>

          {multiSite && (
            <p className="mx-auto mt-6 max-w-lg text-sm font-sans text-muted">
              This certificate covers the {sites.length} sites listed in the annex overleaf.
            </p>
          )}
        </div>

        <dl className="mt-12 grid grid-cols-3 gap-4 border-t border-outline-variant pt-5 text-center font-sans">
          <div>
            <dt className="eyebrow">Certificate number</dt>
            <dd className="num mt-1 text-sm">{cert.number}</dd>
          </div>
          <div>
            <dt className="eyebrow">Issued</dt>
            <dd className="num mt-1 text-sm">{fmtDate(cert.issueDate)}</dd>
          </div>
          <div>
            <dt className="eyebrow">Valid until</dt>
            <dd className="num mt-1 text-sm">{fmtDate(cert.expiryDate)}</dd>
          </div>
        </dl>

        <p className="mt-8 text-center text-xs font-sans leading-relaxed text-faint">
          This certificate remains the property of {issuer.name} and is valid only while the holder maintains
          the certified system and completes the surveillance programme. Its status can be verified
          against the public register using the certificate number above.
        </p>
      </article>

      {multiSite && (
        <article className="panel mx-auto max-w-[860px] break-before-page px-14 py-14 font-serif">
          <header className="text-center">
            <Letterhead issuer={issuer} variant="certificate" />
            <h1 className="mt-6 text-sm font-sans font-medium uppercase tracking-[0.32em] text-muted">
              Annex — sites covered
            </h1>
            <p className="num mt-2 text-sm font-sans text-muted">{cert.number}</p>
          </header>

          <table className="data mt-8">
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col">Address</th>
                <th scope="col" className="text-right">Employees</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id}>
                  <td className="font-sans">
                    {s.name}
                    {s.isHeadOffice && <span className="ml-2 stamp">Head office</span>}
                  </td>
                  <td className="font-sans text-sm text-muted">{s.address || "—"}</td>
                  <td className="text-right">{s.employees}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="mt-8 text-center text-xs font-sans leading-relaxed text-faint">
            This annex forms part of the certificate above and is valid only with it. Sites are
            audited on a sampling basis under IAF MD 1:2018; all sites are covered across the
            certification cycle.
          </p>
        </article>
      )}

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
