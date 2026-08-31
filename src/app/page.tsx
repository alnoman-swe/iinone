import Link from "next/link";
import {
  Award,
  CalendarClock,
  FileWarning,
  MapPinned,
  MoveRight,
  ShieldCheck,
} from "lucide-react";

import { ROLES, SCHEME_NAMES, type Role } from "@/lib/domain";
import { TABLES } from "@/lib/manday";
import { RetypeStage } from "@/components/site/RetypeStage";
import { DerivationMachine } from "@/components/site/DerivationMachine";
import { TemplateBench } from "@/components/site/TemplateBench";

/*
  ============================================================================
  The front door
  ============================================================================
  The page has one argument and makes it four times, in four different ways,
  without ever asking the reader to take it on faith:

    1. The pile   — five documents repeating one fact, and disagreeing.
    2. The spine  — the eleven states everything else hangs off.
    3. The engine — the real manday code, with its working shown.
    4. The bench  — a form schema being edited into a different form.

  Paper is cream and white. The engine is deep forest. That single cut is the
  page's whole visual thesis: documents on one side, the machine on the other.
*/

export default function LandingPage() {
  return (
    <div className="flex min-h-full flex-col bg-surface text-on-surface">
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

function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface/90 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-6">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5 rounded-lg outline-offset-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary font-display text-xs font-bold tracking-tight text-on-primary transition-colors duration-200 group-hover:bg-forest-900">
            IIN
          </span>
          <span className="font-display text-[0.9375rem] font-semibold tracking-tight">IINONE</span>
        </Link>

        <nav className="ml-auto hidden items-center gap-1 md:flex">
          {[
            ["#spine", "The cycle"],
            ["#engine", "Manday engine"],
            ["#bench", "Templates"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-md px-3 py-1.5 text-sm font-semibold text-muted transition-colors duration-150 hover:bg-charcoal-100 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>

        <Link href="/register" className="btn btn-sm ml-auto md:ml-3">
          Open the register
        </Link>
      </div>
    </header>
  );
}

/* -------------------------------------------------------------------------- */

function Hero() {
  return (
    <section className="relative overflow-hidden px-6 pb-20 pt-16 sm:pt-24">
      <div className="aura site-drift absolute -left-40 -top-48 h-[36rem] w-[36rem] bg-mint-200/70" aria-hidden />
      <div
        className="aura site-drift absolute -right-56 top-40 h-[30rem] w-[30rem] bg-cream-300/80"
        style={{ animationDelay: "-11s" }}
        aria-hidden
      />

      <div className="relative mx-auto max-w-6xl">
        <p className="site-eyebrow text-forest-800">For ISO/IEC 17021-1 certification bodies</p>

        <h1 className="mt-5 max-w-4xl font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-[3.5rem]">
          One record carries the whole
          <br className="hidden sm:block" /> certification cycle.
        </h1>

        <div className="mt-7 grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div>
            <p className="max-w-2xl text-lg leading-relaxed text-muted">
              Lead to certificate, in one place. The application, the audit programme, the priced
              proposal, every audit report and the certificate all read from the same client record
              — so changing the headcount changes all of them, and none of them can quietly
              disagree.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/register" className="btn btn-lg">
                Open the register
                <MoveRight size={18} strokeWidth={2.4} aria-hidden />
              </Link>
              <a href="#engine" className="btn btn-lg btn-quiet">
                Run the manday engine
              </a>
            </div>
          </div>

          {/*
            The duration tables the engine ships with, named by the document
            they came from. In this trade the clause reference is the proof.
          */}
          <div className="lg:border-l lg:border-outline-variant lg:pl-8">
            <p className="site-eyebrow text-muted">Duration tables included</p>
            <dl className="mt-3">
              {(Object.keys(TABLES) as (keyof typeof TABLES)[]).map((id) => (
                <div
                  key={id}
                  className="flex items-baseline justify-between gap-3 border-b border-outline-variant py-1.5 last:border-0"
                >
                  <dt className="text-[0.8125rem] font-semibold text-ink">{SCHEME_NAMES[id]}</dt>
                  <dd className="site-clause whitespace-nowrap text-muted">
                    {TABLES[id].rule.replace("IAF ", "")}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="mt-14 max-w-4xl">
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
  assessor will ask what came out of each step.
*/
const STAGES: { state: string; makes: string }[] = [
  { state: "Lead", makes: "Enquiry, owner, estimated value" },
  { state: "Application", makes: "Application form, filled from a template" },
  { state: "Application review", makes: "Scope and competence check, recorded" },
  { state: "Audit programme (APR)", makes: "Mandays per stage, with the derivation" },
  { state: "Proposal", makes: "Priced three-year schedule" },
  { state: "Contracted", makes: "Acceptance, on the record" },
  { state: "Stage 1 audit", makes: "Readiness report and site sample" },
  { state: "Stage 2 audit", makes: "Audit report, findings graded" },
  { state: "Technical review", makes: "Independent review by someone who did not audit" },
  { state: "Certification decision", makes: "Decision record and its basis" },
  { state: "Certified", makes: "Certificate, plus a multi-site annex" },
];

function Spine() {
  return (
    <section id="spine" className="scroll-mt-20 border-t border-outline-variant bg-surface-container px-6 py-20">
      <div className="mx-auto max-w-3xl">
        <p className="site-eyebrow text-forest-800">The spine</p>
        <h2 className="mt-4 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
          Eleven states, one thread.
        </h2>
        <p className="mt-4 text-lg leading-relaxed text-muted">
          Everything a certification body produces belongs to a cycle. There is no proposals system
          to reconcile against an audits system, because there is only the cycle and the things
          hanging off it.
        </p>

        <ol className="relative mt-12 pl-10">
          {/* The rail draws itself down the page as you read. */}
          <span
            className="site-rail-y absolute bottom-4 left-[0.6875rem] top-2 w-px bg-forest-300"
            aria-hidden
          />

          {STAGES.map((s, i) => (
            <li
              key={s.state}
              className="site-rise relative pb-6 last:pb-0"
              style={{ "--i": i } as React.CSSProperties}
            >
              <span
                className="absolute -left-10 top-1 flex h-6 w-6 items-center justify-center rounded-full border border-forest-300 bg-surface-container text-[0.625rem] font-semibold text-forest-800"
                style={{ fontFamily: "var(--font-mono)" }}
                aria-hidden
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="font-display text-base font-semibold text-ink">{s.state}</h3>
              <p className="mt-0.5 text-sm leading-relaxed text-muted">{s.makes}</p>
            </li>
          ))}
        </ol>

        <div className="mt-10 flex items-start gap-3 rounded-xl border border-forest-300 bg-forest-100 px-5 py-4">
          <CalendarClock size={18} strokeWidth={2.2} className="mt-0.5 shrink-0 text-forest-800" aria-hidden />
          <p className="text-sm leading-relaxed text-forest-900">
            Then it loops: surveillance at twelve and twenty-four months, recertification before the
            third anniversary. The dates are computed from the Stage 2 end date, not typed into a
            reminder.
          </p>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function Engine() {
  return (
    <section id="engine" className="site-machine scroll-mt-20 px-6 py-20">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <p className="site-eyebrow text-mint-300">The manday engine</p>
          <h2 className="mt-4 font-display text-3xl font-semibold tracking-tight text-cream-100 sm:text-[2.5rem] sm:leading-[1.1]">
            The number that shows its working.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-forest-300">
            Audit duration is where a certification body loses money and loses findings. Move the
            dials. Every line below is produced by the same code that prices a real proposal, and
            every line cites the mandatory document it came from.
          </p>
        </div>

        <div className="mt-10">
          <DerivationMachine />
        </div>

        <p className="site-clause mt-4 leading-relaxed text-forest-300">
          Tables transcribed from IAF MD 5:2019, MD 1:2018, MD 11:2019 and MD 22:2019. Unverified
          tables say so, in the derivation and on the proposal, until someone signs them off against
          a controlled copy.
        </p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

const HANDS: { role: Role; does: string }[] = [
  { role: "SALES", does: "Takes the enquiry" },
  { role: "APP_REVIEWER", does: "Checks scope and competence" },
  { role: "SCHEME_MANAGER", does: "Sets the audit programme" },
  { role: "AUDITOR", does: "Audits and raises findings" },
  { role: "TECHNICAL_REVIEWER", does: "Reviews the evidence" },
  { role: "DECISION_MAKER", does: "Grants or refuses" },
  { role: "ADMIN", does: "Issues the certificate" },
];

/* One record, seven pairs of hands. The highlight walks the row on a loop. */
function Relay() {
  const step = 0.85;
  const total = HANDS.length * step;

  return (
    <section className="border-t border-outline-variant px-6 py-20">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <p className="site-eyebrow text-forest-800">Impartiality</p>
          <h2 className="mt-4 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
            Seven pairs of hands. Nothing retyped between them.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted">
            ISO 17021 will not let the auditor decide, or the salesperson review. The record moves;
            the facts do not change on the way. Every hand-off is stamped with who did it and when.
          </p>
        </div>

        <ol className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HANDS.map((h, i) => (
            <li
              key={h.role}
              className="panel relative overflow-hidden px-4 py-4"
              style={{ "--i": i } as React.CSSProperties}
            >
              {/* The record, passing through. */}
              <span
                className="pointer-events-none absolute inset-0 bg-secondary-container"
                style={{
                  animation: `relay ${total}s linear ${i * step}s infinite`,
                  opacity: 0,
                }}
                aria-hidden
              />
              <div className="relative">
                <span className="site-clause text-muted">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-1 font-display text-sm font-semibold text-ink">
                  {ROLES[h.role]}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{h.does}</p>
              </div>
            </li>
          ))}

          <li className="flex items-center gap-3 rounded-xl border border-dashed border-outline-variant px-4 py-4">
            <ShieldCheck size={18} strokeWidth={2.2} className="shrink-0 text-forest-800" aria-hidden />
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
    <section id="bench" className="scroll-mt-20 border-t border-outline-variant bg-surface-container px-6 py-20">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-3xl">
          <p className="site-eyebrow text-forest-800">Templates</p>
          <h2 className="mt-4 font-display text-3xl font-semibold tracking-tight sm:text-[2.5rem] sm:leading-[1.1]">
            Change the form without changing the software.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted">
            Every form and every document in IINONE is a schema held in the database and drawn by
            one renderer. Edit the template on the left; the form on the right is already different.
            Tick the shift question and watch a field that nobody coded appear.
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
    Icon: CalendarClock,
    title: "Surveillance that chases itself",
    body: "Due dates derive from the Stage 2 end date. The register shows what is overdue before the client does.",
  },
  {
    Icon: FileWarning,
    title: "Findings with a clock on them",
    body: "Major, minor and OFI, each with its response, evidence and closure — and the ones still open on the front page.",
  },
  {
    Icon: MapPinned,
    title: "Multi-site, without a mode switch",
    body: "Add a second site and the sample size, the duration and the certificate annex all change on their own.",
  },
  {
    Icon: Award,
    title: "Certificates printed, not pasted",
    body: "The certificate and its site annex render from the cycle. Nothing is transcribed into a Word template.",
  },
];

function Rest() {
  return (
    <section className="border-t border-outline-variant px-6 py-20">
      <div className="mx-auto grid max-w-6xl gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {REST.map((f, i) => (
          <div
            key={f.title}
            className="site-rise panel panel-interactive px-5 py-5"
            style={{ "--i": i } as React.CSSProperties}
          >
            <f.Icon size={20} strokeWidth={2.2} className="text-forest-800" aria-hidden />
            <h3 className="mt-3 font-display text-base font-semibold text-ink">{f.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function Closing() {
  return (
    <section className="px-6 pb-20">
      <div className="site-machine site-grid mx-auto max-w-6xl rounded-2xl px-8 py-14 text-center">
        <h2 className="mx-auto max-w-2xl font-display text-3xl font-semibold tracking-tight text-cream-100 sm:text-[2.5rem] sm:leading-[1.1]">
          Open it with the seed data and click through a full cycle.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-forest-300">
          Switch roles in the header to see the impartiality rules bite. Nothing is behind a form.
        </p>
        <Link href="/register" className="btn btn-lg btn-invert mt-8">
          Open the register
          <MoveRight size={18} strokeWidth={2.4} aria-hidden />
        </Link>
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
        <span className="site-clause ml-auto rounded-xs bg-secondary-container px-2 py-1 font-semibold text-forest-900">
          Prototype — no authentication
        </span>
      </div>
    </footer>
  );
}
