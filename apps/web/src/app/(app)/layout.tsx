import Link from "next/link";
import { redirect } from "next/navigation";
import { currentActor } from "@/lib/session";
import { isClient } from "@iinone/core/portal";
import { ROLES } from "@iinone/core/domain";
import { logout } from "@/app/auth-actions";
import { MainNav } from "@/components/MainNav";
import { CommandPalette, CommandTrigger } from "@/components/CommandPalette";
import { NotificationBell } from "@/components/NotificationBell";
import { DevReset } from "@/components/DevReset";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Gauge } from "@/components/icons";
import { api } from "@/lib/api";
import type { Entry } from "@iinone/core/activity";

/** Product chrome. Everything behind the front door renders inside this. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  // A client has no business in the register. The server actions refuse them
  // regardless; this is so a client who types the URL lands somewhere sensible.
  if (isClient(actor.roles)) redirect("/portal");

  // The bell's own contents: a count for the glyph and the newest few for the
  // panel behind it, both cheap enough to sit in a layout that renders on
  // every page.
  const [unread, recent] = await Promise.all([
    api<{ count: number }>("/activity/unread").then((r) => r.count),
    api<Entry[]>("/activity?limit=8"),
  ]);
  const bell = { entries: recent, unread, seenAt: actor.activitySeenAt, actorId: actor.id, zone: actor.zone };

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <CommandPalette />

      {/* The spine: fixed dark rail, the registrar's furniture. */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-spine lg:flex">
        <Link
          href="/work"
          className="group mx-3 mt-4 flex items-center gap-2.5 rounded-md px-3 py-2.5 outline-offset-4"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
            IIN
          </span>
          <span className="leading-tight">
            <span className="block font-display text-[0.9375rem] font-semibold tracking-tight text-white">
              IINONE
            </span>
            <span className="block text-[0.6875rem] text-spine-muted">
              Certification register
            </span>
          </span>
        </Link>

        <div className="mx-3 mt-5 flex items-center gap-2">
          <CommandTrigger />
          <NotificationBell id="notif-spine" {...bell} />
          <ThemeToggle />
        </div>

        <div className="mt-5 flex-1">
          <MainNav />
          {actor.superAdmin && (
            <Link href="/platform" className="pc-nav-link mx-3 mt-4">
              <Gauge size={18} aria-hidden />
              Platform console
            </Link>
          )}
        </div>

        {/* The actor card. Who is acting is a first-class fact in this trade. */}
        <div className="mx-3 mb-4 mt-8 space-y-2.5 border-t border-spine-line pt-4">
          <div className="px-1 leading-tight">
            <div className="text-sm font-semibold text-spine-ink">{actor.name}</div>
            <div className="mt-0.5 text-[0.6875rem] text-spine-muted">
              {actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}
            </div>
          </div>
          <form action={logout}>
            <button className="btn btn-sm btn-quiet w-full" type="submit">
              Sign out
            </button>
          </form>
          <DevReset className="" />
          <p className="px-1 text-[0.6875rem] leading-relaxed text-spine-muted/80">
            Durations require verification against controlled copies of the IAF
            mandatory documents.
          </p>
        </div>
      </aside>

      {/* Compact strip for narrow screens: same nav, laid flat. */}
      <header className="no-print sticky top-0 z-20 border-b border-spine-line bg-spine lg:hidden">
        <div className="flex h-14 items-center gap-3 px-4">
          <Link href="/work" className="flex shrink-0 items-center gap-2 outline-offset-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-mint-300 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
              IIN
            </span>
            <span className="font-display text-[0.9375rem] font-semibold tracking-tight text-white">
              IINONE
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <CommandTrigger />
            <NotificationBell id="notif-strip" {...bell} />
            <ThemeToggle />
            <form action={logout}>
              <button className="btn btn-sm btn-quiet" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </div>
        <div className="border-t border-spine-line py-2">
          <MainNav horizontal />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="min-h-dvh px-4 py-6 outline-none sm:px-6 sm:py-8 lg:pl-66 lg:pr-10 xl:pl-70">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
