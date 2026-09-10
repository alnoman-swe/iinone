import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { listActors } from "@/lib/session";
import { getIssuer } from "@/lib/settings-server";
import { SCHEME_NAMES, STATES } from "@/lib/domain";
import { APPLICATION_KEY } from "@/lib/workflow";
import { totals, statusOf } from "@/lib/invoice";
import { ActorSwitcher } from "@/components/ActorSwitcher";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CycleSwitcher, PortalNav, type NavBadges } from "@/components/PortalNav";

const SPINE_SELECT =
  "input min-h-0 h-9 w-full cursor-pointer border-spine-line bg-spine-raised py-0 text-[0.8125rem] font-semibold text-spine-ink";

const schemesOf = (json: string) =>
  (JSON.parse(json || "[]") as { standard: string }[])
    .map((s) => SCHEME_NAMES[s.standard] ?? s.standard)
    .join(" · ");

/** The portal's furniture: same spine as the register, scoped to one client. */
export default async function PortalCycleLayout({
  children,
  params,
}: LayoutProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;

  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;

  const [siblings, actors, invoices, issuer] = await Promise.all([
    prisma.certificationCycle.findMany({
      where: { organizationId: cycle.organizationId },
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true, schemes: true },
    }),
    listActors(),
    prisma.invoice.findMany({
      where: { cycleId, kind: "INVOICE" },
      include: { lines: true, payments: true },
    }),
    getIssuer(),
  ]);

  // What is actually waiting on the client, shown against the nav item that
  // resolves it. A badge that is not actionable is noise, so drafts and settled
  // invoices never count.
  const application = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  const owing = invoices.filter((inv) => {
    const t = totals(inv.lines, inv.payments, inv.fxRate);
    const status = statusOf(inv, t, new Date());
    return status === "ISSUED" || status === "OVERDUE" || status === "PART_PAID";
  }).length;

  const badges: NavBadges = {
    application: cycle.state === "APPLICATION" && !application?.submittedAt ? 1 : undefined,
    findings: cycle.auditEvents.flatMap((a) => a.findings).filter((f) => f.status === "OPEN").length || undefined,
    invoices: owing || undefined,
  };

  const identity = (
    <div className="leading-tight">
      <div className="text-sm font-semibold text-spine-ink">{cycle.organization.name}</div>
      <div className="mt-0.5 text-[0.6875rem] text-spine-muted">{actor.name}</div>
    </div>
  );

  return (
    <>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-spine lg:flex">
        <Link href="/portal" className="mx-3 mt-4 flex items-center gap-2.5 rounded-md px-3 py-2.5 outline-offset-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
            IIN
          </span>
          <span className="leading-tight">
            <span className="block font-display text-[0.9375rem] font-semibold tracking-tight text-white">
              IINONE
            </span>
            <span className="block text-[0.6875rem] text-spine-muted">Client portal</span>
          </span>
        </Link>

        {siblings.length > 1 && (
          <div className="mx-3 mt-5">
            <p className="spine-group mb-2 px-1">Certification</p>
            <CycleSwitcher
              current={cycle.id}
              className={SPINE_SELECT}
              cycles={siblings.map((s) => ({
                id: s.id,
                label: schemesOf(s.schemes) || s.reference,
              }))}
            />
          </div>
        )}

        <div className="mt-6 flex-1">
          <PortalNav cycleId={cycle.id} badges={badges} />
        </div>

        <div className="mx-3 mb-4 mt-8 space-y-2.5 border-t border-spine-line pt-4">
          <div className="px-1">{identity}</div>
          <ActorSwitcher
            actors={actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }))}
            current={actor.id}
            className={SPINE_SELECT}
          />
          <ThemeToggle />
          <p className="px-1 text-[0.6875rem] leading-relaxed text-spine-muted/80">
            IINONE is accredited to ISO/IEC 17021-1. Prototype — no authentication.
          </p>
        </div>
      </aside>

      <header className="no-print sticky top-0 z-20 border-b border-spine-line bg-spine lg:hidden">
        <div className="flex h-14 items-center gap-3 px-4">
          <Link href="/portal" className="flex shrink-0 items-center gap-2 outline-offset-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
              IIN
            </span>
            <span className="font-display text-[0.9375rem] font-semibold tracking-tight text-white">
              IINONE
            </span>
          </Link>
          <div className="ml-auto w-40">
            <ActorSwitcher
              actors={actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }))}
              current={actor.id}
              className={SPINE_SELECT}
            />
          </div>
          <ThemeToggle />
        </div>
        <div className="border-t border-spine-line px-3 py-2">
          <PortalNav cycleId={cycle.id} badges={badges} horizontal />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="min-h-dvh px-6 py-8 outline-none lg:pl-66 lg:pr-10 xl:pl-70">
        <div className="mx-auto max-w-5xl">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-outline-variant pb-5">
            <div>
              <p className="eyebrow">{cycle.organization.name}</p>
              <h1 className="page-title mt-1">{schemesOf(cycle.schemes) || "Certification"}</h1>
            </div>
            <div className="text-right">
              <span className="num block text-xs text-muted">{cycle.reference}</span>
              <span className="mt-1 block text-sm font-semibold">
                {STATES[cycle.state as keyof typeof STATES] ?? cycle.state}
              </span>
            </div>
          </div>
          {children}

          {/* Every portal screen ends with a way to reach a person. The portal
              tells a client to "contact us" in several places; this is where. */}
          <footer className="mt-12 border-t border-outline-variant pt-5 text-sm text-muted">
            <p>
              Questions about your certification?{" "}
              {issuer.contact ? (
                <>
                  Contact <span className="font-medium text-ink">{issuer.name}</span> at{" "}
                  <span className="whitespace-pre-line font-medium text-ink">{issuer.contact}</span>.
                </>
              ) : (
                <>Reply to any email from {issuer.name} and we will pick it up.</>
              )}
            </p>
          </footer>
        </div>
      </main>
    </>
  );
}
