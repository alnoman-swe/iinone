import type { ReactNode } from "react";
import Link from "next/link";

import { Spotlight } from "@/components/AuthSpotlight";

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
    <div className="absolute inset-[13%]">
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
        <circle className="cert-ripple" cx="120" cy="120" r="70" fill="none" stroke="currentColor" strokeWidth="1" />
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
    <div className="mx-auto w-full max-w-lg">
      <div className="relative mx-[6px] h-px bg-spine-line">
        <div className="cert-fill absolute inset-0 origin-left bg-mint-300" />
      </div>
      <ol className="relative -mt-[7px] flex justify-between">
        {STEPS.map((step, i) => (
          <li key={step} className={`cert-step cert-step-${i} flex w-0 flex-col items-center gap-2.5 first:items-start last:items-end`}>
            <span className="cert-dot h-3 w-3 rounded-full border border-spine-line bg-spine ring-4 ring-spine" />
            <span className="cert-label text-xs whitespace-nowrap text-spine-muted">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The record behind each beat: one client per standard, under audit until the seal lands. */
const ENTRIES = [
  ["Meghna Textiles Ltd", "ISO 9001:2015", "C-2026-0418"],
  ["Padma Agro Foods", "ISO 14001:2015", "C-2026-0419"],
  ["Delta Steel Works", "ISO 45001:2018", "C-2026-0420"],
  ["Northwind Data Ltd", "ISO 27001:2022", "C-2026-0421"],
];

function Entry() {
  return (
    <div className="cert-entry relative mx-auto h-[4.75rem] w-full max-w-lg overflow-hidden rounded-xl border border-spine-line bg-spine-raised/70 backdrop-blur-sm [@media(max-height:780px)]:hidden">
      <div className="cert-entry-scan absolute inset-y-0 w-24" />
      {ENTRIES.map(([client, std, no], i) => (
        <div
          key={no}
          className="cert-std absolute inset-0 flex items-center gap-4 px-4"
          style={{ animationDelay: `${i * 8}s` }}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-spine font-display text-xs font-bold text-mint-300 ring-1 ring-spine-line">
            {client.split(" ").slice(0, 2).map((w) => w[0]).join("")}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{client}</div>
            <div className="mt-0.5 truncate text-xs text-spine-muted">
              {std} <span className="tabular-nums">{no}</span>
            </div>
          </div>
          <div className="relative h-6 w-24 text-xs font-semibold">
            <span className="cert-status-wip absolute inset-0 flex items-center justify-end gap-1.5 text-spine-muted">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
              Under audit
            </span>
            <span className="cert-status-done absolute inset-0 flex items-center justify-end gap-1.5 text-mint-300">
              <svg viewBox="0 0 16 16" aria-hidden className="h-3.5 w-3.5">
                <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Issued
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The four kinds of work a CB does, drifting round the one register. Each lights
 * as the beat reaches it: enquiry at application, audit through the stages,
 * certificate as the seal lands, invoice right after.
 */
const ICON = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const NODES = [
  { at: "left-[17%] top-[17%]", delay: "0s", d: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5l8.5 6 8.5-6" /></> },
  { at: "left-[83%] top-[17%]", delay: "2.6s", d: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6" /></> },
  { at: "left-[83%] top-[83%]", delay: "5.8s", d: <><circle cx="12" cy="9" r="5" /><path d="M9 13.5L7.5 21l4.5-2.5 4.5 2.5L15 13.5" /></> },
  { at: "left-[17%] top-[83%]", delay: "6.8s", d: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></> },
];

function Orbit() {
  return (
    <div className="relative mx-auto aspect-square w-[min(100%,32rem,56dvh)]">
      <Seal />
      <div className="cert-orbit absolute inset-0">
        {NODES.map(({ at, delay, d }, i) => (
          <span key={i} className={`absolute ${at} -translate-x-1/2 -translate-y-1/2`}>
            <span className="cert-orbit-counter relative block">
              <span className="cert-node-shadow absolute top-full left-1/2 mt-3 h-2.5 w-12 -translate-x-1/2 rounded-full" style={{ animationDelay: `${i * -1.4}s` }} />
              <span className="cert-float block" style={{ animationDelay: `${i * -1.4}s` }}>
                <span className="cert-node flex h-[3.75rem] w-[3.75rem] items-center justify-center rounded-[1.1rem]" style={{ animationDelay: delay }}>
                  <svg viewBox="0 0 24 24" className="h-6 w-6" {...ICON}>
                    {d}
                  </svg>
                </span>
              </span>
            </span>
          </span>
        ))}
      </div>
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
    <div className="grid min-h-dvh bg-surface text-on-surface lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="cert-scene relative isolate hidden flex-col gap-8 overflow-hidden bg-spine p-12 xl:p-14 text-spine-ink lg:sticky lg:top-0 lg:flex lg:h-dvh">
        <div aria-hidden className="cert-grid absolute inset-0 -z-10" />
        <Spotlight />
        <div aria-hidden className="cert-glow absolute top-1/3 left-1/2 -z-10 h-[34rem] w-[34rem] -translate-x-1/2 -translate-y-1/2 rounded-full" />
        <Mark className="cert-rise text-spine-ink" />
        <div className="cert-tilt my-auto space-y-10 [@media(max-height:820px)]:space-y-7" aria-hidden>
          <Orbit />
          <Pipeline />
          <Entry />
        </div>
      </aside>

      <div className="flex flex-col items-center justify-center px-4 py-12 sm:px-8">
        <Mark className="mb-10 lg:hidden" />
        <main id="main" className="auth-enter w-full max-w-[26rem]">
          {children}
        </main>
      </div>
    </div>
  );
}
