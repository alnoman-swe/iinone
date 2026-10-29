import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  Certificate,
  ClipboardText,
  ClockCountdown,
  Compass,
  Diamond,
  FlowArrow,
  Gauge,
  Gavel,
  Grains,
  Handshake,
  HardDrives,
  HardHat,
  Layout,
  Leaf,
  ListChecks,
  ListMagnifyingGlass,
  Lock,
  MapPinArea,
  Package,
  PhoneCall,
  Receipt,
  Scales,
  ShieldCheck,
  Stamp,
  Tray,
  Users,
  Warning,
} from "@/components/icons";

import { ROLES, SCHEME_NAMES, type Role } from "@iinone/core/domain";
import { TABLES } from "@iinone/core/manday";
import { RetypeStage } from "@/components/site/RetypeStage";
import { DerivationMachine } from "@/components/site/DerivationMachine";
import { TemplateBench } from "@/components/site/TemplateBench";

/*
  ============================================================================
  The front door
  ============================================================================
  The page has one argument and makes it five times, in five different ways,
  without ever asking the reader to take it on faith. Each way is a numbered
  exhibit, because this is a trade where an assessor reads a tabbed file and
  expects to be told which tab they are on:

    01 The pile   — five documents repeating one fact, and disagreeing.
    02 The spine  — the eleven states everything else hangs off.
    03 The engine — the real manday code, with its working shown.
    04 The relay  — one record, seven pairs of hands, nothing retyped.
    05 The bench  — a form schema being edited into a different form.

  Colour is the filing system. Every exhibit sets `--accent` once and its
  plate, badges, rule and card edges all read it: forest for the cycle, mint
  for the instrument, iris for the review side of the trade, brass for the
  paperwork. Brass is the certificate's own metal and is rationed to two
  places — the seal at the end, and the last inch of the cycle rail.

  Paper is cream and white. The engine is deep forest. That single cut is the
  page's whole visual thesis: documents on one side, the machine on the other.
*/

/* Ink per exhibit. Named so the sections read as a filing system, not a palette. */
const INK = {
  cycle: "var(--color-forest-800)",
  instrument: "var(--color-mint-300)",
  review: "var(--color-iris-500)",
  paper: "var(--color-brass-700)",
  drift: "var(--color-error)",
} as const;

export default function LandingPage() {
  return (
    <div className="theme-light flex min-h-full flex-col bg-surface text-on-surface">
      <SiteHeader />

      <main className="flex-1">
        <Hero />
        <Spine />
        <Engine />
        <Relay />
        <Bench />
        <Rest />
        <Closing />
      </main>

      <SiteFooter />
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/* The tab at the head of every exhibit: its number, its name, its ink. */
function Plate({ n, name }: { n: string; name: string }) {
  return (
    <span className="site-plate">
      <span className="site-plate-num">{n}</span>
      {name}
    </span>
  );
}

/* -------------------------------------------------------------------------- */

function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface/85 backdrop-blur-md">
      {/* The file's edge: the four inks, in the order the page uses them. */}
      <div
        className="h-px w-full"
        style={{
          background: `linear-gradient(to right, ${INK.cycle}, ${INK.review} 38%, ${INK.paper} 68%, var(--color-brass-300))`,
        }}
        aria-hidden
      />

      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-6">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5 rounded-lg outline-offset-4">
          <span className="site-seal h-9 w-9" style={{ "--seal-face": "#012b18" } as React.CSSProperties}>
            <span className="font-display text-[0.5625rem] font-bold tracking-tight text-mint-300">
              IIN
            </span>
          </span>
          <span className="font-display text-[0.9375rem] font-semibold tracking-tight">IINONE</span>
        </Link>

        <nav className="ml-auto hidden items-center gap-1 md:flex">
          {[
            ["#spine", "The cycle", INK.cycle],
            ["#engine", "Manday engine", INK.review],
            ["#bench", "Templates", INK.paper],
          ].map(([href, label, ink]) => (
            <a
              key={href}
              href={href}
              style={{ "--accent": ink } as React.CSSProperties}
              className="group flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold text-muted transition-colors duration-150 hover:bg-charcoal-100 hover:text-ink"
            >
              <span
                className="h-1.5 w-1.5 rounded-full transition-transform duration-200 group-hover:scale-150"
                style={{ background: "var(--accent)" }}
                aria-hidden
              />
              {label}
            </a>
          ))}
        </nav>

        <Link href="/login" className="btn btn-sm btn-quiet ml-auto md:ml-3">
          Sign in
        </Link>
        <Link href="/signup" className="btn btn-sm">
          Get started
        </Link>
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------------- */

/*
  The six schemes the engine ships duration tables for, each with the discipline
  it belongs to. The icon is the discipline; the mono line is the clause. In
  this trade the clause reference is the proof, so it is never abbreviated away.
*/
const SCHEMES: { id: keyof typeof TABLES; Icon: typeof Leaf; ink: string }[] = [
  { id: "ISO9001", Icon: Diamond, ink: "var(--color-forest-800)" },
  { id: "ISO14001", Icon: Leaf, ink: "var(--color-forest-600)" },
  { id: "ISO45001", Icon: HardHat, ink: "var(--color-warning)" },
  { id: "ISO22000", Icon: Grains, ink: "var(--color-brass-700)" },
  { id: "ISO27001", Icon: Lock, ink: "var(--color-iris-500)" },
  { id: "ISO20000", Icon: HardDrives, ink: "var(--color-charcoal-700)" },
];

function Hero() {
  return (
    <section className="relative overflow-hidden px-6 pb-20 pt-16 sm:pt-24">
      <div className="aura site-drift absolute -left-40 -top-48 h-[36rem] w-[36rem] bg-mint-200/70" aria-hidden />
      <div
        className="aura site-drift absolute -right-56 top-40 h-[30rem] w-[30rem] bg-cream-300/80"
        style={{ animationDelay: "-11s" }}
        aria-hidden
      />
      {/* The review side of the trade, present as a colour before it is a section. */}
      <div
        className="aura site-drift absolute -right-24 -top-56 h-[26rem] w-[26rem] bg-iris-100"
        style={{ animationDelay: "-6s", opacity: 0.75 }}
        aria-hidden
      />
      <div
        className="site-vellum pointer-events-none absolute inset-0 opacity-40"
        style={{ maskImage: "radial-gradient(70% 60% at 50% 30%, black, transparent)" }}
        aria-hidden
      />

      <div className="relative mx-auto max-w-6xl">
        <p className="site-eyebrow text-forest-800">For ISO/IEC 17021-1 certification bodies</p>

        <h1 className="mt-5 max-w-4xl font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-[3.5rem]">
          One record carries the whole
          <br className="hidden sm:block" /> certification cycle.
        </h1>

        <div className="mt-7 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div>
            <p className="max-w-2xl text-lg leading-relaxed text-muted">
              Lead to certificate, in one place. The application, the audit programme, the priced
              proposal, every audit report and the certificate all read from the same client record
              — so changing the headcount changes all of them, and none of them can quietly
              disagree.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="btn btn-lg">
                Start your register
                <ArrowRight size={20} aria-hidden />
              </Link>
              <a href="#engine" className="btn btn-lg btn-quiet">
                Run the manday engine
              </a>
            </div>
          </div>

          {/* The duration tables the engine ships with, named by the document they came from. */}
          <div className="lg:border-l lg:border-outline-variant lg:pl-8">
            <p className="site-eyebrow text-muted">Duration tables included</p>
            <dl className="mt-3.5 space-y-2">
              {SCHEMES.map(({ id, Icon, ink }) => (
                <div
                  key={id}
                  style={{ "--accent": ink } as React.CSSProperties}
                  className="flex items-center gap-3"
                >
                  <span className="site-badge site-badge-sm">
                    <Icon size={18} aria-hidden />
                  </span>
                  <dt className="text-[0.8125rem] font-semibold text-ink">{SCHEME_NAMES[id]}</dt>
                  <dd className="site-clause ml-auto whitespace-nowrap text-muted">
                    {TABLES[id].rule.replace("IAF ", "")}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="site-clause mt-3 border-t border-outline-variant pt-2.5 text-muted">
              {SCHEMES.length} schemes · {Object.values(TABLES).reduce((n, t) => n + t.bands.length, 0)} bands ·
              every one cited
            </p>
          </div>
        </div>

        <div className="mt-14 max-w-5xl" style={{ "--accent": INK.drift } as React.CSSProperties}>
          <Plate n="01" name="The pile" />
          <div className="site-accent-rule mt-3.5 mb-5" aria-hidden />
          <RetypeStage />
        </div>

        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted">
          A wrong headcount in the proposal is a commercial loss. A wrong headcount in the
          certificate annex is an accreditation finding. Both start the same way — someone typed it
          again.
        </p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

/*
  The eleven states of `MAIN_PATH`, each paired with the artefact it leaves
  behind. The numbering is not decoration: this is an ordered process and an
  assessor will ask what came out of each step. The icon is the act, not the
  document — what a person physically does at that state.
*/
const STAGES: { state: string; makes: string; Icon: typeof Tray }[] = [
  { state: "Lead", makes: "Enquiry, owner, estimated value", Icon: Tray },
  { state: "Application", makes: "Application form, filled from a template", Icon: ClipboardText },
  { state: "Application review", makes: "Scope and competence check, recorded", Icon: ListMagnifyingGlass },
  { state: "Audit programme (APR)", makes: "Mandays per stage, with the derivation", Icon: Calendar },
  { state: "Proposal", makes: "Priced three-year schedule", Icon: Receipt },
  { state: "Contracted", makes: "Acceptance, on the record", Icon: Handshake },
  { state: "Stage 1 audit", makes: "Readiness report and site sample", Icon: Compass },
  { state: "Stage 2 audit", makes: "Audit report, findings graded", Icon: ListChecks },
  { state: "Technical review", makes: "Independent review by someone who did not audit", Icon: Scales },
  { state: "Certification decision", makes: "Decision record and its basis", Icon: Gavel },
  { state: "Certified", makes: "Certificate, plus a multi-site annex", Icon: Certificate },
];

/*
  The three standings the rail runs through. It is the legend for the gradient
  on `.site-rail-cycle`, and the only reason the sticky column has a floor.
*/
const STANDINGS: [string, string, string][] = [
  ["01–03", "Enquiry", "var(--color-charcoal-300)"],
  ["04–10", "Under audit", "var(--color-forest-600)"],
  ["11", "Certified", "var(--color-brass-500)"],
];

function Spine() {
  return (
    <section
      id="spine"
      className="scroll-mt-20 border-t border-outline-variant bg-surface-container px-6 py-14"
      style={{ "--accent": INK.cycle } as React.CSSProperties}
    >
      <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-12 lg:grid-cols-[21rem_minmax(0,1fr)]">
        {/*
          The argument stays on screen while its evidence scrolls past it. On a
          narrow viewport there is no room for that, so it simply stacks.
        */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <Plate n="02" name="The spine" />
          <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
            Eleven states, one thread.
          </h2>
          <div className="site-accent-rule mt-5 max-w-xs" aria-hidden />
          <p className="mt-5 flex items-start gap-3 text-base leading-relaxed text-muted">
            <FlowArrow size={28} className="site-live-hover shrink-0 text-forest-800" aria-hidden />
            <span>
              Everything a certification body produces belongs to a cycle. There is no proposals
              system to reconcile against an audits system, because there is only the cycle and the
              things hanging off it.
            </span>
          </p>

          <dl className="mt-8 grid gap-3 border-t border-outline-variant pt-6">
            {STANDINGS.map(([range, label, ink]) => (
              <div key={label} className="flex items-center gap-3">
                <span className="h-6 w-[3px] rounded-full" style={{ background: ink }} aria-hidden />
                <dt className="site-clause w-14 shrink-0 font-semibold text-muted">{range}</dt>
                <dd className="text-sm font-semibold text-ink">{label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div>
          {/* Fixed-height window: `view()` reads the nearest scroller, so the reading head still tracks. */}
          <div className="max-h-[26rem] overflow-y-auto py-1 pl-1 pr-3">
          <ol className="relative grid pl-14">
            {/*
              The rail draws itself down the page as you read, and changes colour
              with the record's standing: grey while it is an enquiry, forest once
              it is being audited, brass at the certificate.
            */}
            <span
              className="site-rail-y site-rail-cycle col-start-1 row-start-1 -mb-[1.375rem] -ml-[2.6875rem] mt-[1.375rem] w-[2px] justify-self-start rounded-full [grid-row-end:-2]"
              aria-hidden
            />

            {STAGES.map((s, i) => {
              const last = i === STAGES.length - 1;
              return (
                <li
                  key={s.state}
                  className="site-stage relative col-start-1 pb-4 last:pb-0"
                  style={
                    {
                      gridRow: i + 1,
                      "--i": i,
                      "--accent": last ? "var(--color-brass-700)" : INK.cycle,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className="site-badge site-badge-live absolute -left-[3.75rem] top-2.5"
                    aria-hidden
                  >
                    <s.Icon size={22} strokeWidth={1.75} absoluteStrokeWidth />
                  </span>
                  <div className="site-stage-card relative overflow-hidden rounded-xl border bg-surface py-4 pl-6 pr-5">
                    {/* The reading head: it fills as the row enters the band and drains as it leaves. */}
                    <span className="site-stage-bar absolute inset-y-0 left-0 w-[3px]" aria-hidden />
                    <span className="site-stage-num pointer-events-none absolute -right-1 -top-1.5" aria-hidden>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div className="relative flex items-baseline gap-2.5">
                      <span
                        className="site-clause font-semibold"
                        style={{ color: "var(--accent)" }}
                        aria-hidden
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <h3 className="font-display text-base font-semibold text-ink">{s.state}</h3>
                    </div>
                    <p className="relative mt-0.5 max-w-md text-sm leading-relaxed text-muted">{s.makes}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          </div>

          <div className="site-rise mt-6 flex items-start gap-4 rounded-xl border border-forest-300 bg-forest-100 px-5 py-4">
            <span className="site-badge shrink-0 bg-surface-container">
              <ClockCountdown size={26} className="site-live-flip" aria-hidden />
            </span>
            <p className="text-sm leading-relaxed text-forest-900">
              Then it loops: surveillance at twelve and twenty-four months, recertification before the
              third anniversary. The dates are computed from the Stage 2 end date, not typed into a
              reminder.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function Engine() {
  return (
    <section
      id="engine"
      className="site-machine site-grid scroll-mt-20 px-6 py-20"
      style={{ "--accent": INK.instrument } as React.CSSProperties}
    >
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <span
            className="site-plate"
            style={{ background: "rgb(192 255 165 / 0.1)", borderColor: "rgb(192 255 165 / 0.3)" }}
          >
            <span className="site-plate-num text-forest-900">03</span>
            The engine
          </span>
          <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-cream-100 sm:text-[2.5rem] sm:leading-[1.1]">
            The number that shows its working.
          </h2>
          <div className="site-accent-rule mt-5 max-w-xs" aria-hidden />
          <p className="mt-5 flex items-start gap-3 text-lg leading-relaxed text-forest-300">
            <Gauge size={28} className="site-live-knock mt-0.5 shrink-0 text-mint-300" aria-hidden />
            <span>
              Audit duration is where a certification body loses money and loses findings. Move the
              dials. Every line below is produced by the same code that prices a real proposal, and
              every line cites the mandatory document it came from.
            </span>
          </p>
        </div>

        <div className="mt-10">
          <DerivationMachine />
        </div>

        <p className="site-clause mt-4 flex items-start gap-2 leading-relaxed text-forest-300">
          <ShieldCheck size={18} className="shrink-0 text-mint-300" aria-hidden />
          <span>
            Tables transcribed from IAF MD 5:2019, MD 1:2018, MD 11:2019 and MD 22:2019. Unverified
            tables say so, in the derivation and on the proposal, until someone signs them off
            against a controlled copy.
          </span>
        </p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const HANDS: { role: Role; does: string; Icon: typeof Tray }[] = [
  { role: "SALES", does: "Takes the enquiry", Icon: PhoneCall },
  { role: "APP_REVIEWER", does: "Checks scope and competence", Icon: ListMagnifyingGlass },
  { role: "SCHEME_MANAGER", does: "Sets the audit programme", Icon: Calendar },
  { role: "AUDITOR", does: "Audits and raises findings", Icon: ListChecks },
  { role: "TECHNICAL_REVIEWER", does: "Reviews the evidence", Icon: Scales },
  { role: "DECISION_MAKER", does: "Grants or refuses", Icon: Gavel },
  { role: "ADMIN", does: "Issues the certificate", Icon: Stamp },
];

/* One record, seven pairs of hands. The highlight walks the row on a loop. */
function Relay() {
  const step = 0.85;
  const total = HANDS.length * step;

  return (
    <section
      className="border-t border-outline-variant px-6 py-20"
      style={{ "--accent": INK.review } as React.CSSProperties}
    >
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <Plate n="04" name="The relay" />
          <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
            Seven pairs of hands. Nothing retyped between them.
          </h2>
          <div className="site-accent-rule mt-5 max-w-xs" aria-hidden />
          <p className="mt-5 flex items-start gap-3 text-lg leading-relaxed text-muted">
            <Users size={28} className="site-live-hover mt-0.5 shrink-0 text-iris-500" aria-hidden />
            <span>
              ISO 17021 will not let the auditor decide, or the salesperson review. The record
              moves; the facts do not change on the way. Every hand-off is stamped with who did it
              and when.
            </span>
          </p>
        </div>

        <ol className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HANDS.map((h, i) => (
            <li
              key={h.role}
              className="panel site-card relative overflow-hidden px-4 py-4"
              style={{ "--i": i } as React.CSSProperties}
            >
              {/* The record, passing through. */}
              <span
                className="pointer-events-none absolute inset-0 bg-iris-100"
                style={{
                  animation: `relay ${total}s linear ${i * step}s infinite`,
                  opacity: 0,
                }}
                aria-hidden
              />
              <div className="relative">
                <div className="flex items-center gap-2.5">
                  <span className="site-badge site-badge-sm">
                    <h.Icon size={18} aria-hidden />
                  </span>
                  <span className="site-clause ml-auto text-muted">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="mt-2.5 font-display text-sm font-semibold text-ink">
                  {ROLES[h.role]}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{h.does}</p>
              </div>
            </li>
          ))}

          <li className="flex items-start gap-3 rounded-xl border border-dashed border-iris-400/50 bg-iris-100/40 px-4 py-4">
            <ShieldCheck size={22} className="site-live-stamp shrink-0 text-iris-500" aria-hidden />
            <p className="text-sm leading-relaxed text-muted">
              The audit log records every transition, so the trail exists before an assessor asks
              for it.
            </p>
          </li>
        </ol>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function Bench() {
  return (
    <section
      id="bench"
      className="site-vellum scroll-mt-20 border-t border-outline-variant bg-surface-container px-6 py-20"
      style={{ "--accent": INK.paper } as React.CSSProperties}
    >
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <Plate n="05" name="The bench" />
          <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
            Change the form without changing the software.
          </h2>
          <div className="site-accent-rule mt-5 max-w-xs" aria-hidden />
          <p className="mt-5 flex items-start gap-3 text-lg leading-relaxed text-muted">
            <Layout
              size={28}
              className="site-live-stamp mt-0.5 shrink-0 text-brass-700"
              aria-hidden
            />
            <span>
              Every form and every document in IINONE is a schema held in the database and drawn by
              one renderer. Edit the template on the left; the form on the right is already
              different. Tick the shift question and watch a field that nobody coded appear.
            </span>
          </p>
        </div>

        <div className="mt-10">
          <TemplateBench />
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const REST = [
  {
    Icon: ClockCountdown,
    motion: "site-live-flip",
    ink: "var(--color-forest-800)",
    title: "Surveillance that chases itself",
    body: "Due dates derive from the Stage 2 end date. The register shows what is overdue before the client does.",
  },
  {
    Icon: Warning,
    motion: "site-live-knock",
    ink: "var(--color-error)",
    title: "Findings with a clock on them",
    body: "Major, minor and OFI, each with its response, evidence and closure — and the ones still open on the front page.",
  },
  {
    Icon: MapPinArea,
    motion: "site-live-hover",
    ink: "var(--color-iris-500)",
    title: "Multi-site, without a mode switch",
    body: "Add a second site and the sample size, the duration and the certificate annex all change on their own.",
  },
  {
    Icon: Certificate,
    motion: "site-live-stamp",
    ink: "var(--color-brass-700)",
    title: "Certificates printed, not pasted",
    body: "The certificate and its site annex render from the cycle. Nothing is transcribed into a Word template.",
  },
];

function Rest() {
  return (
    <section className="border-t border-outline-variant px-6 py-20">
      <div className="mx-auto max-w-6xl">
        <p className="site-eyebrow flex items-center gap-2 text-muted">
          <Package size={18} className="site-live-hover" aria-hidden />
          Also in the box
        </p>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {REST.map((f, i) => (
            <div
              key={f.title}
              className="site-rise panel site-card px-5 py-5"
              style={{ "--i": i, "--accent": f.ink } as React.CSSProperties}
            >
              <span className="site-badge">
                <f.Icon size={26} className={f.motion} aria-hidden />
              </span>
              <h3 className="mt-3.5 font-display text-base font-semibold text-ink">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

/*
  The close. A certification body's one premium object is the certificate it
  issues, so the page ends on its seal — the only place, with the last inch of
  the cycle rail, where the brass is spent.
*/
function Closing() {
  return (
    <section className="px-6 pb-20">
      <div className="site-machine site-grid relative mx-auto max-w-6xl overflow-hidden rounded-2xl px-8 py-16 text-center">
        <div className="relative mx-auto flex max-w-2xl flex-col items-center">
          <span className="site-seal h-20 w-20">
            <Stamp size={36} className="site-live-stamp text-brass-300" aria-hidden />
          </span>

          <p className="site-eyebrow site-foil mt-6">Your own register, in a minute</p>

          <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-cream-100 sm:text-[2.5rem] sm:leading-[1.1]">
            Create a register and run a full cycle, lead to certificate.
          </h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-forest-300">
            Invite your colleagues, hand out the roles, and watch the impartiality rules bite.
          </p>
          <Link href="/signup" className="btn btn-lg btn-invert mt-8">
            Start your register
            <ArrowRight size={20} aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-outline-variant px-6 py-10">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3">
        <span className="font-display text-sm font-semibold text-ink">IINONE</span>
        <span className="site-clause text-muted">
          Certification lifecycle management · ISO/IEC 17021-1
        </span>
        <span className="site-clause ml-auto flex items-center gap-1.5 rounded-xs bg-warning-container px-2 py-1 font-semibold text-on-warning-container">
          <Warning size={16} aria-hidden />
          Prototype — no authentication
        </span>
      </div>
    </footer>
  );
}
