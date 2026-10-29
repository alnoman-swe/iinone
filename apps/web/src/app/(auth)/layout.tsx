import type { ReactNode } from "react";
import Link from "next/link";

function Mark({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`flex items-center gap-2.5 outline-offset-4 ${className}`}>
      <span className="flex h-9 w-9 items-center justify-center rounded-md bg-spine font-display text-[0.6875rem] font-bold tracking-tight text-mint-300 ring-1 ring-spine-line">
        IIN
      </span>
      <span className="font-display text-[0.9375rem] font-semibold tracking-tight">IINONE</span>
    </Link>
  );
}

/** Each 8s beat certifies one standard; the pipeline and the seal run on the same clock. */
const STANDARDS = [
  ["ISO 9001", "Quality"],
  ["ISO 14001", "Environment"],
  ["ISO 45001", "Health & safety"],
  ["ISO 27001", "Information security"],
];
const STEPS = ["Application", "Stage 1", "Stage 2", "Certified"];

function Seal() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[21rem]">
      <svg viewBox="0 0 240 240" aria-hidden className="absolute inset-0 h-full w-full text-mint-300">
        <defs>
          <path id="seal-ring" d="M120 120 m-86 0 a86 86 0 1 1 172 0 a86 86 0 1 1 -172 0" />
        </defs>
        <circle cx="120" cy="120" r="112" fill="none" stroke="currentColor" strokeOpacity=".2" />
        <g className="cert-spin-rev">
          <circle cx="120" cy="120" r="100" fill="none" stroke="currentColor" strokeOpacity=".45" strokeDasharray="2 5" />
        </g>
        <g className="cert-spin">
          <text fill="currentColor" fillOpacity=".65" fontSize="10" className="font-display font-semibold">
            {/* textLength = ring circumference (2π·86), so the phrase closes on itself without a seam. */}
            <textPath href="#seal-ring" textLength="540" lengthAdjust="spacing">
              AUDITED · CERTIFIED · REGISTERED · AUDITED · CERTIFIED · REGISTERED ·
            </textPath>
          </text>
        </g>
        <circle cx="120" cy="120" r="70" fill="none" stroke="currentColor" strokeOpacity=".3" />
        <circle className="cert-stamp-ring" cx="120" cy="120" r="70" fill="none" stroke="currentColor" strokeWidth="2" pathLength="1" />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="relative h-16 w-44">
          {STANDARDS.map(([code, scope], i) => (
            <div key={code} className="cert-std absolute inset-0 text-center" style={{ animationDelay: `${i * 8}s` }}>
              <div className="font-display text-[1.625rem] leading-tight font-semibold tracking-tight">{code}</div>
              <div className="mt-1 text-xs text-spine-muted">{scope}</div>
            </div>
          ))}
        </div>
        <div className="cert-badge mt-2 flex items-center gap-1.5 rounded-full bg-mint-300 px-2.5 py-1 text-xs font-semibold text-spine">
          <svg viewBox="0 0 16 16" aria-hidden className="h-3 w-3">
            <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Certified
        </div>
      </div>
    </div>
  );
}

function Pipeline() {
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="relative mx-[6px] h-px bg-spine-line">
        <div className="cert-fill absolute inset-0 origin-left bg-mint-300" />
      </div>
      <ol className="-mt-[7px] flex justify-between">
        {STEPS.map((step, i) => (
          <li key={step} className={`cert-step cert-step-${i} flex w-0 flex-col items-center gap-2.5 first:items-start last:items-end`}>
            <span className="cert-dot h-3 w-3 rounded-full border border-spine-line bg-spine" />
            <span className="cert-label text-xs whitespace-nowrap text-spine-muted">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The front door's own shell: nothing to navigate, nothing to leak. Whoever is
 * here is not signed in, so it carries the product's mark rather than any
 * certification body's identity.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-surface text-on-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="cert-scene relative isolate hidden flex-col justify-between gap-10 overflow-hidden bg-spine p-12 text-spine-ink lg:flex">
        <div aria-hidden className="cert-grid absolute inset-0 -z-10" />
        <div aria-hidden className="cert-glow absolute top-1/3 left-1/2 -z-10 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full" />
        <Mark className="text-spine-ink" />
        <div className="space-y-12" aria-hidden>
          <Seal />
          <Pipeline />
        </div>
        <p className="max-w-sm font-display text-[1.75rem] leading-tight font-semibold tracking-tight">
          Audits, certificates and invoices in one register.
        </p>
      </aside>

      <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-8">
        <Mark className="mb-10 lg:hidden" />
        <main id="main" className="w-full max-w-[26rem]">
          {children}
        </main>
      </div>
    </div>
  );
}
