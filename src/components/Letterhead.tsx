import type { Issuer } from "@/lib/settings-server";

/**
 * The issuer half of a document header, from the Settings → Certification body
 * screen. One component so a change of name, address or accreditation reaches
 * the proposal, the invoice, the certificate and the payment page together.
 *
 * `certificate` is the same information laid out for ceremony: centred, no
 * postal detail, because the accreditation mark is what has to be legible
 * there (ISO 17021-1 §8.3).
 */
export function Letterhead({
  issuer,
  variant = "document",
}: {
  issuer: Issuer;
  variant?: "document" | "certificate";
}) {
  if (variant === "certificate")
    return (
      <div className="text-center">
        <div className="font-mono text-xl font-medium tracking-[0.3em]">{issuer.name}</div>
        {issuer.legalName && (
          <div className="mt-1 font-sans text-xs text-muted">{issuer.legalName}</div>
        )}
        <div className="stamp mt-1.5 font-sans">{issuer.accreditation}</div>
      </div>
    );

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
