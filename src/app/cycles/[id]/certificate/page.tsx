import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { SCHEME_NAMES } from "@/lib/domain";
import { programme } from "@/lib/schedule";
import { PrintButton } from "@/components/PrintButton";
import { Empty, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

export default async function CertificatePage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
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
          <h2 className="eyebrow">Certificate</h2>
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

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Tag pen={STATUS_PEN[cert.status] ?? "muted"}>{cert.status}</Tag>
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
          <div className="font-mono text-xl font-semibold tracking-[0.3em]">GRS</div>
          <div className="stamp mt-1.5 font-sans">Accredited to ISO/IEC 17021-1</div>
          <h1 className="mt-8 text-[13px] font-sans font-semibold uppercase tracking-[0.32em] text-muted">
            Certificate of registration
          </h1>
        </header>

        <div className="mt-10 text-center">
          <p className="text-[13px] font-sans text-muted">This is to certify that</p>
          <p className="mt-3 text-3xl leading-tight">{cycle.organization.name}</p>
          <p className="mt-2 whitespace-pre-line text-[14px] text-muted">
            {cycle.organization.address}
            {cycle.organization.country ? `\n${cycle.organization.country}` : ""}
          </p>

          <p className="mx-auto mt-8 max-w-lg text-[13px] font-sans text-muted">
            operates a management system which has been assessed and found to conform to
          </p>
          <ul className="mt-3 space-y-1">
            {schemes.map((s) => (
              <li key={s} className="text-xl">
                {SCHEME_NAMES[s] ?? s}
              </li>
            ))}
          </ul>

          <p className="mx-auto mt-8 max-w-lg text-[13px] font-sans text-muted">
            for the following scope
          </p>
          <p className="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed">{cert.scope}</p>
        </div>

        <dl className="mt-12 grid grid-cols-3 gap-4 border-t border-rule pt-5 text-center font-sans">
          <div>
            <dt className="eyebrow">Certificate number</dt>
            <dd className="num mt-1 text-[13px]">{cert.number}</dd>
          </div>
          <div>
            <dt className="eyebrow">Issued</dt>
            <dd className="num mt-1 text-[13px]">{fmtDate(cert.issueDate)}</dd>
          </div>
          <div>
            <dt className="eyebrow">Valid until</dt>
            <dd className="num mt-1 text-[13px]">{fmtDate(cert.expiryDate)}</dd>
          </div>
        </dl>

        <p className="mt-8 text-center text-[11px] font-sans leading-relaxed text-faint">
          This certificate remains the property of GRS and is valid only while the holder maintains
          the certified system and completes the surveillance programme. Its status can be verified
          against the public register using the certificate number above.
        </p>
      </article>

      <section className="no-print panel mx-auto max-w-[860px]">
        <div className="panel-head">
          <h2 className="eyebrow">Surveillance programme</h2>
          <span className="stamp">Derived from the decision date</span>
        </div>
        <table className="data">
          <thead>
            <tr>
              <th>Activity</th>
              <th>Due</th>
              <th className="text-right">Days remaining</th>
              <th>Basis</th>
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
                <td className="font-sans text-[12px] text-muted">{item.rule}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
