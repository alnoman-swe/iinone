import { Cormorant_Garamond } from "next/font/google";

import type { Issuer } from "@iinone/core/issuer";
import { CERTIFICATE_STATUSES, SCHEME_NAMES } from "@iinone/core/domain";
import { fmtDate } from "@/components/ui";

/*
  The certificate is a physical object first: it is framed on a wall and
  handed to auditors. So it keeps its own paper and ink in dark mode, is laid
  out as landscape A4, and sizes everything in container units so the same
  sheet scales from a phone screen to 297mm without reflowing.

  The register and the client portal both render this one component, so what
  the client downloads is exactly what the body issued.
*/
const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600", "700"], style: ["normal", "italic"] });

const PAPER = "#fbf8f0";
const INK = "#1a1f2b";
const FOREST = "#073d31";
const BRASS = "#b58b1f";
const BRASS_LIGHT = "#e6c976";
const MUTED = "#5f6878";

/** A hypotrochoid — the banknote rosette. Computed once per server boot. */
const spiro = (() => {
  const R = 60, r = 23, d = 38, turns = 23, steps = 1400;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * turns;
    const x = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
    const y = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M${pts.join("L")}Z`;
})();

/** The seal's scalloped rim: alternating radii round the circle. */
const scallop = (() => {
  const n = 72, pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rad = i % 2 ? 46 : 50;
    pts.push(`${(rad * Math.cos(a)).toFixed(2)},${(rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
})();

/** Frame, guilloché band and corner flourishes, drawn in millimetres on a 297×210 sheet. */
function Frame() {
  const corner = "M0,0 h18 M0,0 v18 M3,3 h10 M3,3 v10 M3,3 l6,6 M9,9 m-1.4,0 a1.4,1.4 0 1,0 2.8,0 a1.4,1.4 0 1,0 -2.8,0";
  return (
    <svg viewBox="0 0 297 210" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <pattern id="cert-lattice" width="4" height="4" patternUnits="userSpaceOnUse">
          {[[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]].map(([cx, cy]) => (
            <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="2.2" fill="none" stroke={FOREST} strokeWidth="0.12" opacity="0.55" />
          ))}
        </pattern>
      </defs>
      <rect x="6" y="6" width="285" height="198" fill="none" stroke={FOREST} strokeWidth="0.7" />
      {/* The band between the two rules, cut out with even-odd. */}
      <path
        fillRule="evenodd"
        fill="url(#cert-lattice)"
        d="M8,8 h281 v194 h-281 Z M14,14 v182 h269 v-182 Z"
      />
      <rect x="8" y="8" width="281" height="194" fill="none" stroke={FOREST} strokeWidth="0.25" />
      <rect x="14" y="14" width="269" height="182" fill="none" stroke={FOREST} strokeWidth="0.25" />
      <rect x="16" y="16" width="265" height="178" fill="none" stroke={BRASS} strokeWidth="0.35" />
      {[
        "translate(18 18)",
        "translate(279 18) scale(-1 1)",
        "translate(18 192) scale(1 -1)",
        "translate(279 192) scale(-1 -1)",
      ].map((t) => (
        <path key={t} transform={t} d={corner} fill="none" stroke={BRASS} strokeWidth="0.35" />
      ))}
      <path d={spiro} transform="translate(148.5 108) scale(0.78)" fill="none" stroke={FOREST} strokeWidth="0.12" opacity="0.09" />
    </svg>
  );
}

/** Foil seal with the certificate number set round the rim. */
function Seal({ number, year }: { number: string; year: number }) {
  return (
    <svg viewBox="-55 -55 110 110" className="h-full w-full drop-shadow-[0_0.3cqw_0.4cqw_rgba(122,92,16,0.35)]" aria-hidden>
      <defs>
        <radialGradient id="cert-foil" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#f7e7b0" />
          <stop offset="0.45" stopColor={BRASS_LIGHT} />
          <stop offset="1" stopColor={BRASS} />
        </radialGradient>
        <path id="cert-rim" d="M0,-33 a33,33 0 1,1 -0.01,0" />
      </defs>
      <path d={scallop} fill="url(#cert-foil)" stroke="#7a5c10" strokeWidth="0.6" />
      <circle r="40" fill="none" stroke="#7a5c10" strokeWidth="0.5" />
      <circle r="27" fill="none" stroke="#7a5c10" strokeWidth="0.5" />
      <text fill="#5a430b" fontSize="6.2" letterSpacing="1.1" fontFamily="ui-monospace, monospace" fontWeight="600">
        {/* Stretched to the rim's circumference (2π·33) so any number length closes the circle. */}
        <textPath href="#cert-rim" textLength="205" lengthAdjust="spacing">
          {`${number} ✦ CERTIFIED ✦ `}
        </textPath>
      </text>
      <path d="M-12,1 l8,8 l16,-18" fill="none" stroke="#5a430b" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <text y="20" textAnchor="middle" fill="#5a430b" fontSize="7" fontWeight="700" letterSpacing="0.8">
        {year}
      </text>
    </svg>
  );
}

/** Diagonal stamp across a certificate that is no longer in force. */
function VoidStamp({ status }: { status: string }) {
  if (status === "ACTIVE") return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
      <span
        className="rotate-[-18deg] rounded-[0.6cqw] border-[0.35cqw] px-[2cqw] py-[0.4cqw] font-sans text-[6cqw] font-black uppercase tracking-[0.2em] opacity-30"
        style={{ color: "#ad1734", borderColor: "#ad1734" }}
      >
        {CERTIFICATE_STATUSES[status as keyof typeof CERTIFICATE_STATUSES] ?? status}
      </span>
    </div>
  );
}

const sheet = `${serif.className} cert-sheet @container relative mx-auto aspect-[297/210] w-full max-w-[1100px] overflow-hidden rounded-sm shadow-[0_1px_2px_rgba(0,0,0,0.08),0_12px_40px_-12px_rgba(0,0,0,0.35)]`;

export type CertificateData = {
  number: string;
  version: number;
  status: string;
  schemes: string;
  scope: string;
  issueDate: Date;
  expiryDate: Date;
};

export function CertificateDoc({
  issuer,
  cert,
  organization,
  sites,
  signatory,
  verifyUrl,
}: {
  issuer: Issuer;
  cert: CertificateData;
  organization: { name: string; address: string; country: string };
  sites: { id: string; name: string; address: string; employees: number; isHeadOffice: boolean }[];
  /** Whoever recorded the certification decision. */
  signatory?: string;
  /** The public check; its address is printed in the small print. */
  verifyUrl?: string;
}) {
  const schemes = cert.schemes.split(",").filter(Boolean);
  // IAF MD 1 §9.5.3 — a multi-site certificate must name the sites it covers,
  // on the certificate itself or in an annex referenced from it.
  const multiSite = sites.length > 1;
  const address = [organization.address, organization.country].filter(Boolean).join(", ").replace(/\n+/g, ", ");
  // A long scope must still fit the sheet; shrink the type rather than clip the wording.
  const scopeSize = cert.scope.length > 420 ? "text-[1cqw]" : cert.scope.length > 220 ? "text-[1.15cqw]" : "text-[1.35cqw]";

  return (
    <div className="cert-print space-y-6">
      {/* Only rendered on certificate routes, so these print rules stay scoped to them:
          paper carries the sheets alone, edge to edge, whatever layout wraps them. */}
      <style>{`@media print {
        @page { size: A4 landscape; margin: 0; }
        body :not(:has(.cert-print)):not(.cert-print):not(.cert-print *) { display: none !important; }
        body :has(.cert-print) { margin: 0 !important; padding: 0 !important; max-width: none !important; }
        .cert-print { margin: 0 !important; }
        .cert-print > * + * { margin-top: 0 !important; }
        .cert-sheet { width: 297mm !important; max-width: none !important; height: 210mm; border-radius: 0 !important;
          box-shadow: none !important; break-after: page; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      }`}</style>

      <article className={sheet} style={{ background: PAPER, color: INK }}>
        <Frame />
        <VoidStamp status={cert.status} />

        <div className="absolute inset-x-[10%] top-[9.5%] bottom-[9%] flex flex-col items-center text-center">
          <header>
            <div className="font-mono text-[1.25cqw] font-medium uppercase tracking-[0.35em]" style={{ color: FOREST }}>
              {issuer.name}
            </div>
            <div className="mt-[0.3cqw] font-sans text-[0.75cqw] uppercase tracking-[0.18em]" style={{ color: MUTED }}>
              {issuer.accreditation}
            </div>
          </header>

          <h1 className={`${serif.className} mt-[1.8cqw] leading-none`}>
            <span className="block text-[4.6cqw] font-semibold tracking-[0.04em]" style={{ color: FOREST }}>
              Certificate
            </span>
            <span className="mt-[0.5cqw] flex items-center justify-center gap-[1cqw] font-sans text-[1cqw] font-semibold uppercase tracking-[0.45em]" style={{ color: BRASS }}>
              <span className="h-px w-[5cqw]" style={{ background: BRASS }} />
              of Registration
              <span className="h-px w-[5cqw]" style={{ background: BRASS }} />
            </span>
          </h1>

          <p className="mt-[1.8cqw] text-[1.5cqw] italic" style={{ color: MUTED }}>
            This is to certify that the management system of
          </p>
          <p className="mt-[0.5cqw] max-w-[90%] text-[3.4cqw] font-bold leading-[1.05]" style={{ color: INK }}>
            {organization.name}
          </p>
          {address && (
            <p className="mt-[0.4cqw] max-w-[80%] font-sans text-[0.95cqw]" style={{ color: MUTED }}>
              {address}
            </p>
          )}

          <p className="mt-[1.4cqw] text-[1.4cqw] italic" style={{ color: MUTED }}>
            has been assessed and found to conform to the requirements of
          </p>
          <p className="mt-[0.4cqw] text-[2cqw] font-semibold leading-tight" style={{ color: FOREST }}>
            {schemes.map((s) => SCHEME_NAMES[s] ?? s).join("  ·  ")}
          </p>

          <p className="mt-[1.2cqw] font-sans text-[0.8cqw] font-semibold uppercase tracking-[0.3em]" style={{ color: BRASS }}>
            Scope of certification
          </p>
          <p className={`mt-[0.4cqw] max-w-[78%] leading-snug ${scopeSize}`}>{cert.scope}</p>
          {multiSite && (
            <p className="mt-[0.5cqw] font-sans text-[0.9cqw] italic" style={{ color: MUTED }}>
              Covering the {sites.length} sites listed in the annex to this certificate.
            </p>
          )}

          <div className="mt-auto grid w-full grid-cols-[1fr_auto_1fr] items-end gap-[3cqw]">
            <div className="text-left">
              <div className="h-[2.4cqw] text-[1.9cqw] italic leading-none" style={{ color: FOREST }}>
                {signatory}
              </div>
              <div className="mt-[0.4cqw] h-px" style={{ background: INK, opacity: 0.6 }} />
              <div className="mt-[0.4cqw] font-sans text-[0.85cqw] font-semibold">
                {signatory ? "Certification decision" : "Authorised signatory"}
              </div>
              <div className="font-sans text-[0.75cqw]" style={{ color: MUTED }}>
                For and on behalf of {issuer.legalName || issuer.name}
              </div>
            </div>

            <div className="h-[11cqw] w-[11cqw]">
              <Seal number={cert.number} year={cert.issueDate.getUTCFullYear()} />
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-[1cqw] gap-y-[0.25cqw] text-left font-sans text-[0.85cqw]">
              <dt style={{ color: MUTED }}>Certificate no.</dt>
              <dd className="font-mono font-semibold">{cert.number}</dd>
              <dt style={{ color: MUTED }}>Issue</dt>
              <dd className="font-mono">{cert.version}</dd>
              <dt style={{ color: MUTED }}>Date of issue</dt>
              <dd className="font-mono">{fmtDate(cert.issueDate)}</dd>
              <dt style={{ color: MUTED }}>Valid until</dt>
              <dd className="font-mono font-semibold" style={{ color: FOREST }}>{fmtDate(cert.expiryDate)}</dd>
            </dl>
          </div>

          <p className="mt-[1.2cqw] max-w-[85%] font-sans text-[0.68cqw] leading-relaxed" style={{ color: MUTED }}>
            This certificate remains the property of {issuer.name} and is valid only while the holder maintains the
            certified system and completes the surveillance programme. Its status can be verified against the public
            register using the certificate number above
            {verifyUrl ? <> at <span className="font-mono">{verifyUrl.split("?")[0].replace(/^https?:\/\//, "")}</span></> : ""}.
          </p>
        </div>
      </article>

      {multiSite && (
        <article className={sheet} style={{ background: PAPER, color: INK }}>
          <Frame />
          <VoidStamp status={cert.status} />
          <div className="absolute inset-x-[10%] top-[9.5%] bottom-[9%] flex flex-col">
            <header className="text-center">
              <div className="font-mono text-[1.1cqw] uppercase tracking-[0.35em]" style={{ color: FOREST }}>
                {issuer.name}
              </div>
              <h2 className={`${serif.className} mt-[1cqw] text-[2.6cqw] font-semibold`} style={{ color: FOREST }}>
                Annex — sites covered
              </h2>
              <p className="font-mono text-[0.9cqw]" style={{ color: MUTED }}>
                to certificate {cert.number} · {organization.name}
              </p>
            </header>

            <table className="mt-[2cqw] w-full font-sans text-[0.95cqw]">
              <thead>
                <tr className="text-left text-[0.75cqw] uppercase tracking-[0.15em]" style={{ color: BRASS }}>
                  <th scope="col" className="pb-[0.6cqw] font-semibold">Site</th>
                  <th scope="col" className="pb-[0.6cqw] font-semibold">Address</th>
                  <th scope="col" className="pb-[0.6cqw] text-right font-semibold">Employees</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.id} style={{ borderTop: `1px solid ${BRASS_LIGHT}` }}>
                    <td className="py-[0.5cqw] font-medium">
                      {s.name}
                      {s.isHeadOffice && (
                        <span className="ml-[0.6cqw] text-[0.7cqw] uppercase tracking-wider" style={{ color: BRASS }}>
                          Head office
                        </span>
                      )}
                    </td>
                    <td className="py-[0.5cqw]" style={{ color: MUTED }}>{s.address || "—"}</td>
                    <td className="py-[0.5cqw] text-right font-mono">{s.employees}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="mt-auto text-center font-sans text-[0.7cqw] leading-relaxed" style={{ color: MUTED }}>
              This annex forms part of certificate {cert.number} and is valid only with it. Sites are audited on a
              sampling basis under IAF MD 1:2018; all sites are covered across the certification cycle.
            </p>
          </div>
        </article>
      )}
    </div>
  );
}
