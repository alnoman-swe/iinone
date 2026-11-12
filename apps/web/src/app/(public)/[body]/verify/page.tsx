import { lookup, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";
import { SCHEME_NAMES } from "@iinone/core/domain";
import { certStatusLabel } from "@/components/CertificateSummary";
import { MagnifyingGlass, ShieldCheck, Warning } from "@/components/icons";
import { Callout, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Verify a certificate" };

/**
 * The public check every certificate's small print points to (FR-CERT-3).
 * A plain GET form: works without JavaScript, and the result is a URL a
 * holder can hand to a customer as proof.
 */
export default async function VerifyPage({ params, searchParams }: PageProps<"/[body]/verify">) {
  const [{ body }, query] = await Promise.all([params, searchParams]);
  const number = (typeof query.number === "string" ? query.number : "").trim().slice(0, 80);
  const cert = number
    ? await lookup<Data<AppointmentsService["verifyCertificate"]>>(
        `/public/${body}/certificates/verify?number=${encodeURIComponent(number)}`,
      )
    : null;
  const valid = cert?.status === "ACTIVE";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <p className="eyebrow">Certificate register</p>
        <h1 className="page-title mt-2">Verify a certificate</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Enter the certificate number printed on the certificate to confirm it is genuine and currently in force.
        </p>
      </header>

      <form method="get" className="flex gap-2" role="search">
        <label htmlFor="number" className="sr-only">
          Certificate number
        </label>
        <input
          id="number"
          name="number"
          className="input num flex-1"
          placeholder="e.g. ACME-CERT/QMS/2026/0001"
          defaultValue={number}
          autoComplete="off"
          spellCheck={false}
          required
        />
        <button className="btn btn-primary shrink-0">
          <MagnifyingGlass size={16} aria-hidden />
          Check
        </button>
      </form>

      {number && !cert && (
        <Callout tone="danger" title="No certificate with that number">
          Check the number against the certificate and try again. A certificate that does not appear here was not
          issued by us.
        </Callout>
      )}

      {cert && (
        <section className="panel overflow-hidden" aria-live="polite">
          <div
            className={`flex items-center gap-3 px-6 py-4 ${valid ? "bg-forest-100 text-forest-900" : "bg-error-container text-on-error-container"}`}
          >
            {valid ? <ShieldCheck size={22} aria-hidden /> : <Warning size={22} aria-hidden />}
            <div>
              <p className="font-semibold">{valid ? "Valid certificate" : `Not in force: ${certStatusLabel(cert.status).toLowerCase()}`}</p>
              <p className="text-xs opacity-80">Checked {fmtDate(new Date())} against the register of {cert.issuer.name}</p>
            </div>
          </div>
          <dl className="grid gap-x-6 gap-y-3 px-6 py-5 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted">Certified organisation</dt>
            <dd className="font-semibold text-ink">{cert.organization}</dd>
            <dt className="text-muted">Certificate no.</dt>
            <dd className="num">
              {cert.number} <span className="stamp">· issue {cert.version}</span>
            </dd>
            <dt className="text-muted">Status</dt>
            <dd>
              <Tag pen={STATUS_PEN[cert.status] ?? "muted"}>{certStatusLabel(cert.status)}</Tag>
            </dd>
            <dt className="text-muted">Standards</dt>
            <dd>{cert.schemes.split(",").filter(Boolean).map((s) => SCHEME_NAMES[s] ?? s).join(" · ")}</dd>
            <dt className="text-muted">Scope</dt>
            <dd className="leading-relaxed">{cert.scope}</dd>
            <dt className="text-muted">Issued</dt>
            <dd className="num">{fmtDate(cert.issueDate)}</dd>
            <dt className="text-muted">Valid until</dt>
            <dd className="num font-semibold">{fmtDate(cert.expiryDate)}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
