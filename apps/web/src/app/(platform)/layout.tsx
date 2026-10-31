import Link from "next/link";
import { notFound } from "next/navigation";
import { currentActor } from "@/lib/session";
import { logout } from "@/app/auth-actions";
import { PlatformNav } from "@/components/platform/PlatformNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ArrowUUpLeft } from "@/components/icons";

export const metadata = { title: { template: "%s · Platform console", default: "Platform console" } };

/**
 * The operator's chrome. Same spine as the app, so it feels like one product,
 * but its own nav: nothing in here belongs to a single certification body.
 * A non-operator gets a 404 rather than a 403 — the console is not advertised.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  if (!actor.superAdmin) notFound();

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-spine lg:flex">
        <Link href="/platform" className="mx-3 mt-4 flex items-center gap-2.5 rounded-md px-3 py-2.5 outline-offset-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-iris-400 font-display text-[0.6875rem] font-bold tracking-tight text-spine">
            OPS
          </span>
          <span className="leading-tight">
            <span className="block font-display text-[0.9375rem] font-semibold tracking-tight text-white">IINONE</span>
            <span className="block text-[0.6875rem] text-spine-muted">Platform console</span>
          </span>
        </Link>

        <div className="mt-6 flex-1">
          <PlatformNav />
        </div>

        <div className="mx-3 mb-4 mt-8 space-y-2.5 border-t border-spine-line pt-4">
          <div className="flex items-center justify-between px-1">
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold text-spine-ink">{actor.name}</div>
              <div className="mt-0.5 text-[0.6875rem] text-spine-muted">Platform operator</div>
            </div>
            <ThemeToggle />
          </div>
          <Link href="/work" className="pc-nav-link">
            <ArrowUUpLeft size={16} aria-hidden />
            Back to my workspace
          </Link>
          <form action={logout}>
            <button className="btn btn-sm btn-quiet w-full" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </aside>

      <header className="sticky top-0 z-20 border-b border-spine-line bg-spine lg:hidden">
        <div className="flex h-14 items-center gap-3 px-4">
          <span className="font-display text-[0.9375rem] font-semibold tracking-tight text-white">Platform console</span>
          <Link href="/work" className="btn btn-sm btn-quiet ml-auto">
            Workspace
          </Link>
          <ThemeToggle />
        </div>
        <div className="border-t border-spine-line px-3 py-2">
          <PlatformNav horizontal />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="min-h-dvh px-4 py-8 outline-none sm:px-6 lg:pl-66 lg:pr-10 xl:pl-70">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
