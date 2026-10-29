import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { getIssuer } from "@/lib/settings-server";
import { SCHEME_NAMES, STATES } from "@iinone/core/domain";
import { APPLICATION_KEY } from "@/lib/workflow";
import { totals, statusOf } from "@iinone/core/invoice";
import { logout } from "@/app/auth-actions";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CycleSwitcher, PortalNav, type NavBadges } from "@/components/PortalNav";
import { PortalBell } from "@/components/PortalBell";
import { feed, unreadFor } from "@/lib/activity-server";

const SPINE_SELECT =
  "input min-h-0 h-9 w-full cursor-pointer border-spine-line bg-spine-raised py-0 text-[0.8125rem] font-semibold text-spine-ink";

const schemesOf = (json: string) =>
  (JSON.parse(json || "[]") as { standard: string }[])
    .map((s) => SCHEME_NAMES[s.standard] ?? s.standard)
    .join(" · ");

/** The portal's furniture: the register's dark spine, scoped to one client. */
export default async function PortalCycleLayout({
  children,
  params,
}: LayoutProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;

  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;

  const [siblings, invoices, issuer, unread, recent] = await Promise.all([
    prisma.certificationCycle.findMany({
      where: { organizationId: cycle.organizationId },
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true, schemes: true },
    }),
    prisma.invoice.findMany({
      where: { cycleId, kind: "INVOICE" },
      include: { lines: true, payments: true },
    }),
    getIssuer(),
    unreadFor(actor),
    feed(actor, 12),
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

  const initials = actor.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const bell = { entries: recent, unread, seenAt: actor.activitySeenAt, actorId: actor.id };
  const state = STATES[cycle.state as keyof typeof STATES] ?? cycle.state;
  const brand = (
    <Link href="/portal" className="flex shrink-0 items-center gap-2.5 rounded-lg outline-offset-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
        IIN
      </span>
      <span className="leading-tight">
        <span className="block font-display text-[0.9375rem] font-semibold tracking-tight text-white">IINONE</span>
        <span className="block text-[0.6875rem] text-spine-muted">Client portal</span>
      </span>
    </Link>
  );
  const signOut = (
    <form action={logout}>
      <button className="btn btn-sm btn-quiet w-full" type="submit">
        Sign out
      </button>
    </form>
  );

  return (
    <>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-spine lg:flex">
        <div className="px-6 pt-5">{brand}</div>

        <div className="mx-3 mt-5 flex items-center gap-2">
          <div className="command-trigger num min-w-0 cursor-default hover:!border-spine-line hover:!text-spine-muted">
            <span className="truncate">{cycle.reference}</span>
          </div>
          <PortalBell id="notif-spine" {...bell} />
          <ThemeToggle />
        </div>

        {siblings.length > 1 && (
          <div className="mx-3 mt-6">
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

        <div className="mx-3 mb-4 mt-8 flex items-center gap-3 rounded-xl border border-spine-line bg-spine-raised p-3">
          <span className="portal-avatar bg-mint-300 text-spine" aria-hidden>
            {initials}
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-semibold text-spine-ink">{actor.name}</div>
            <div className="mt-0.5 truncate text-[0.6875rem] text-spine-muted">{cycle.organization.name}</div>
          </div>
        </div>
        <div className="mx-3 mb-5">{signOut}</div>
      </aside>

      <div>
        {/* Compact strip for narrow screens: same nav, laid flat — as in the register. */}
        <header className="no-print sticky top-0 z-20 border-b border-spine-line bg-spine lg:hidden">
          <div className="flex h-14 items-center gap-3 px-4">
            {brand}
            <div className="ml-auto">{signOut}</div>
            <PortalBell id="notif-strip" {...bell} />
            <ThemeToggle />
          </div>
          <div className="border-t border-spine-line px-3 py-2">
            <PortalNav cycleId={cycle.id} badges={badges} horizontal />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-h-dvh px-6 py-8 outline-none lg:pl-66 lg:pr-10 xl:pl-70">
          <div className="mx-auto max-w-5xl">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="min-w-0">
                <h1 className="page-title">{schemesOf(cycle.schemes) || "Certification"}</h1>
                <p className="num mt-1.5 text-sm text-muted">{cycle.reference}</p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container px-3 py-1.5 text-sm font-semibold shadow-sm">
                <span className="h-2 w-2 rounded-full bg-forest-600" aria-hidden />
                {state}
              </span>
            </div>
            {children}

            {/* Every portal screen ends with a way to reach a person. The portal
                tells a client to "contact us" in several places; this is where. */}
            <footer className="mt-14 rounded-xl border border-outline-variant bg-surface-container-low px-5 py-4 text-sm text-muted">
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
      </div>
    </>
  );
}
