import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";
import { notFound } from "next/navigation";

import { requireClientCycle } from "@/lib/portal-server";
import { SCHEME_NAMES, STATES } from "@iinone/core/domain";
import { APPLICATION_KEY } from "@iinone/core/workflow";
import { totals, statusOf } from "@iinone/core/invoice";
import { logout } from "@/app/auth-actions";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CycleSwitcher, PortalNav, type NavBadges } from "@/components/PortalNav";
import { PortalBell } from "@/components/PortalBell";
import type { Entry } from "@iinone/core/activity";
import { todayIn } from "@iinone/core/timezone";

const SPINE_SELECT =
  "input min-h-0 h-9 w-full cursor-pointer border-spine-line bg-spine-raised py-0 text-[0.8125rem] font-semibold text-spine-ink";

/** "ISO 9001 & ISO 14001". Cycles store `{ scheme }`; anything without one is skipped rather than printed blank. */
const schemesOf = (json: string) => {
  const names = (JSON.parse(json || "[]") as { scheme?: string }[])
    .map((s) => s.scheme && (SCHEME_NAMES[s.scheme] ?? s.scheme))
    .filter(Boolean) as string[];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}` : (names[0] ?? "");
};

/** The portal's furniture: the register's dark spine, scoped to one client. */
export default async function PortalCycleLayout({
  children,
  params,
}: LayoutProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;

  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;

  const [{ siblings, invoices, issuer }, unread, recent] = await Promise.all([
    api<Data<PortalService["frame"]>>(`/portal/cycles/${cycleId}/frame`),
    api<{ count: number }>("/activity/unread").then((r) => r.count),
    api<Entry[]>("/activity?limit=12"),
  ]);

  // What is actually waiting on the client, shown against the nav item that
  // resolves it. A badge that is not actionable is noise, so drafts and settled
  // invoices never count.
  const application = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  const owing = invoices.filter((inv) => {
    const t = totals(inv.lines, inv.payments, inv.fxRate);
    const status = statusOf(inv, t, todayIn(actor.bodyZone));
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
  const bell = { entries: recent, unread, seenAt: actor.activitySeenAt, actorId: actor.id, zone: actor.zone };
  const state = STATES[cycle.state as keyof typeof STATES] ?? cycle.state;
  const brand = (
    <Link href="/portal" className="flex shrink-0 items-center gap-2.5 rounded-lg outline-offset-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
        {issuer.name.split(/\s+/).map((w) => w[0]).slice(0, 3).join("").toUpperCase()}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-display text-[0.9375rem] font-semibold tracking-tight text-white">{issuer.name}</span>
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

        <div className="mx-3 mt-5 flex items-center justify-end gap-2">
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
          <div className="flex h-14 items-center gap-2 px-4">
            {brand}
            <div className="ml-auto flex items-center gap-2">
              <PortalBell id="notif-strip" {...bell} />
              <ThemeToggle />
              <div className="w-auto">{signOut}</div>
            </div>
          </div>
          <div className="border-t border-spine-line py-2">
            <PortalNav cycleId={cycle.id} badges={badges} horizontal />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="min-h-dvh px-4 py-6 outline-none sm:px-6 sm:py-8 lg:pl-66 lg:pr-10 xl:pl-70">
          <div className="mx-auto max-w-5xl">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 sm:mb-8">
              <div className="min-w-0">
                <h1 className="page-title">{schemesOf(cycle.schemes) || "Your certification"}</h1>
                <p className="mt-1 text-sm text-muted">
                  {cycle.organization.name} <span className="num ml-1.5 text-faint">{cycle.reference}</span>
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full bg-primary-wash px-3 py-1 text-sm font-semibold text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                {state}
              </span>
            </div>
            {children}

            {/* Every portal screen ends with a way to reach a person. The portal
                tells a client to "contact us" in several places; this is where. */}
            <footer className="mt-12 border-t border-outline-variant pt-5 text-sm text-muted">
              <p>
                Need help? {issuer.contact ? (
                  <>
                    Contact <span className="font-medium text-ink">{issuer.name}</span>:{" "}
                    <span className="whitespace-pre-line">{issuer.contact}</span>
                  </>
                ) : (
                  <>Reply to any email from {issuer.name}.</>
                )}
              </p>
            </footer>
          </div>
        </main>
      </div>
    </>
  );
}
