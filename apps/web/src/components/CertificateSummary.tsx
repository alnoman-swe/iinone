import { CERTIFICATE_STATUSES } from "@iinone/core/domain";
import { addMonths } from "@iinone/core/schedule";
import { CopyLink } from "@/components/CopyLink";
import { PrintButton } from "@/components/PrintButton";
import { Callout, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

const DAY = 86_400_000;

export const certStatusLabel = (status: string) =>
  CERTIFICATE_STATUSES[status as keyof typeof CERTIFICATE_STATUSES] ?? status;

/** What a certificate out of force means, in words both staff and the holder can act on. */
function outOfForce(status: string, expiryDate: Date) {
  if (status === "SUSPENDED")
    return { tone: "warn" as const, title: "Suspended", text: "Certification may not be claimed until it is reinstated. The public check shows it as suspended." };
  if (status === "WITHDRAWN")
    return { tone: "danger" as const, title: "Withdrawn", text: "This certificate is no longer valid. The public check shows it as withdrawn." };
  if (status === "EXPIRED")
    return {
      tone: "danger" as const,
      title: `Expired on ${fmtDate(expiryDate)}`,
      text: `It can be restored by completing recertification by ${fmtDate(addMonths(expiryDate, 6))} (ISO 17021-1 §9.6.3.2.5).`,
    };
  return null;
}

/**
 * The strip above a certificate: is it in force, for how long, and the link
 * that proves it. Staff and the client portal show the same one, so both sides
 * read the same answer.
 */
export function CertificateSummary({
  cert,
  verifyUrl,
  printLabel,
  now,
}: {
  cert: { number: string; version: number; status: string; issueDate: Date; expiryDate: Date };
  verifyUrl: string;
  printLabel?: string;
  /** The office's calendar date, todayIn(actor.bodyZone): days left count whole office days. */
  now: Date;
}) {
  const today = now.getTime();
  const issued = cert.issueDate.getTime();
  const expires = cert.expiryDate.getTime();
  const elapsed = Math.min(100, Math.max(0, ((today - issued) / Math.max(1, expires - issued)) * 100));
  const daysLeft = Math.ceil((expires - today) / DAY);
  const active = cert.status === "ACTIVE";
  const warn = outOfForce(cert.status, cert.expiryDate);
  // The last six months are when recertification has to be under way.
  const late = active && daysLeft <= 183;

  return (
    <div className="no-print mx-auto max-w-275 space-y-3">
      <section className="panel space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Tag pen={STATUS_PEN[cert.status] ?? "muted"}>{certStatusLabel(cert.status)}</Tag>
              <span className="num truncate text-sm font-semibold text-ink">{cert.number}</span>
              <span className="stamp">issue {cert.version}</span>
            </div>
            <p className="mt-1.5 text-sm text-muted">
              Valid until <span className="font-semibold text-ink">{fmtDate(cert.expiryDate)}</span>
              {active && (
                <span className={late ? "text-pen-amber" : ""}>
                  {" · "}
                  {daysLeft > 0 ? `${daysLeft.toLocaleString()} days left` : "expires today"}
                </span>
              )}
            </p>
          </div>
          <PrintButton label={printLabel} />
        </div>

        {/* Where the certificate sits in its three years, so "is renewal close?" needs no arithmetic. */}
        <div>
          <div
            className="relative h-1.5 overflow-hidden rounded-full bg-surface-container-low"
            role="meter"
            aria-label="Certificate period elapsed"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(elapsed)}
          >
            <div
              className={`absolute inset-y-0 left-0 rounded-full ${!active ? "bg-outline" : late ? "bg-warning" : "bg-forest-600"}`}
              style={{ width: `${elapsed}%` }}
            />
          </div>
          <div className="stamp mt-1.5 flex justify-between">
            <span>Issued {fmtDate(cert.issueDate)}</span>
            <span>Expires {fmtDate(cert.expiryDate)}</span>
          </div>
        </div>

        {verifyUrl && <CopyLink url={verifyUrl} label="Public check — share with anyone who asks for proof" />}
      </section>

      {warn && (
        <Callout tone={warn.tone} title={warn.title}>
          {warn.text}
        </Callout>
      )}
    </div>
  );
}
