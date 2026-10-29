import type { Issuer } from "@/lib/settings-server";

/**
 * The issuer half of a document header, from the Settings → Certification body
 * screen. One component so a change of name, address or accreditation reaches
 * the proposal, the invoice and the payment page together. The certificate
 * lays the same fields out for ceremony in `CertificateDoc`.
 */
export function Letterhead({ issuer }: { issuer: Issuer }) {
  return (
    <div>
      <div className="font-mono text-lg font-medium tracking-[0.2em]">{issuer.name}</div>
      <div className="stamp mt-1">{issuer.accreditation}</div>
      {issuer.address && (
        <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-muted">
          {issuer.address}
        </p>
      )}
      {issuer.contact && <p className="mt-1 text-xs text-muted">{issuer.contact}</p>}
    </div>
  );
}

/** Reg numbers and bank details, printed at the foot of anything asking for money. */
export function RemitBlock({ issuer }: { issuer: Issuer }) {
  if (!issuer.remitTo && !issuer.registrations) return null;
  return (
    <section className="mt-6 grid gap-6 border-t border-outline-variant pt-4 sm:grid-cols-2">
      {issuer.remitTo && (
        <div>
          <div className="eyebrow mb-1.5">Remit to</div>
          <p className="whitespace-pre-line text-sm leading-relaxed">{issuer.remitTo}</p>
        </div>
      )}
      {issuer.registrations && (
        <div className={issuer.remitTo ? "sm:text-right" : undefined}>
          <div className="eyebrow mb-1.5">
            {issuer.legalName || issuer.name}
          </div>
          <p className="text-sm text-muted">{issuer.registrations}</p>
        </div>
      )}
    </section>
  );
}
