import Link from "next/link";
import { redirect } from "next/navigation";
import { currentActor, listActors } from "@/lib/session";
import { isClient } from "@/lib/portal";
import { ROLES } from "@/lib/domain";
import { ActorSwitcher } from "@/components/ActorSwitcher";
import { MainNav } from "@/components/MainNav";
import { CommandPalette, CommandTrigger } from "@/components/CommandPalette";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { feed, unreadFor } from "@/lib/activity-server";

const SPINE_SELECT =
  "input min-h-0 h-9 w-full cursor-pointer border-spine-line bg-spine-raised py-0 text-[0.8125rem] font-semibold text-spine-ink";

/** Product chrome. Everything behind the front door renders inside this. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [actor, actors] = await Promise.all([currentActor(), listActors()]);
  // A client has no business in the register. The server actions refuse them
  // regardless; this is so switching to a client actor lands somewhere sensible.
  if (isClient(actor.roles)) redirect("/portal");

  const actorList = actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }));
  // The bell's own contents: a count for the glyph and the newest few for the
  // panel behind it, both cheap enough to sit in a layout that renders on
  // every page.
  const [unread, recent] = await Promise.all([unreadFor(actor), feed(actor, 8)]);
  const bell = { entries: recent, unread, seenAt: actor.activitySeenAt, actorId: actor.id };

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
        </div>

        {/* The actor card. Who is acting is a first-class fact in this trade. */}
        <div className="mx-3 mb-4 mt-8 space-y-2.5 border-t border-spine-line pt-4">
          <div className="px-1 leading-tight">
            <div className="text-sm font-semibold text-spine-ink">{actor.name}</div>
            <div className="mt-0.5 text-[0.6875rem] text-spine-muted">
              {actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}
            </div>
          </div>
          <ActorSwitcher actors={actorList} current={actor.id} className={SPINE_SELECT} />
          <p className="px-1 text-[0.6875rem] leading-relaxed text-spine-muted/80">
            Prototype — no authentication. Durations require verification against
            controlled copies of the IAF mandatory documents.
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
          <div className="ml-auto w-44">
            <ActorSwitcher actors={actorList} current={actor.id} className={SPINE_SELECT} />
          </div>
          <NotificationBell id="notif-strip" {...bell} />
          <ThemeToggle />
        </div>
        <div className="border-t border-spine-line px-3 py-2">
          <MainNav horizontal />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="min-h-dvh px-6 py-8 outline-none lg:pl-66 lg:pr-10 xl:pl-70">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
