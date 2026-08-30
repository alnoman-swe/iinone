import type { Metadata } from "next";
import { Roboto } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { currentActor, listActors } from "@/lib/session";
import { ROLES } from "@/lib/domain";
import { ActorSwitcher } from "@/components/ActorSwitcher";
import { MainNav } from "@/components/MainNav";

const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "IINONE Certification Register",
  description: "Certification lifecycle management for an ISO 17021 certification body.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [actor, actors] = await Promise.all([currentActor(), listActors()]);

  return (
    <html lang="en" className={`${roboto.variable} h-full`}>
      <body className="relative min-h-full flex flex-col overflow-x-hidden">
        {/*
          Ambient layer. Two blurred tonal masses sitting off-canvas behind
          everything, so the page reads as a lit surface rather than a flat
          fill. Decorative only.
        */}
        <div
          className="aura fixed -left-52 -top-56 h-[34rem] w-[34rem] bg-primary-container/50"
          aria-hidden
        />
        <div
          className="aura fixed -right-72 top-[34rem] h-[26rem] w-[26rem] bg-tertiary-container/30"
          aria-hidden
        />

        {/* Tonal, translucent, and blurred — it sits over content, not on it. */}
        <header className="no-print sticky top-0 z-20 border-b border-outline-variant/60 bg-surface/80 backdrop-blur-md">
          <div className="mx-auto flex h-20 max-w-7xl items-center gap-6 px-6">
            <Link
              href="/"
              className="group flex shrink-0 items-center gap-3 rounded-full outline-offset-4"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-sm font-medium tracking-tight text-on-primary shadow-sm transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] group-hover:shadow-md group-active:scale-95">
                IIN
              </span>
              <span className="hidden leading-tight lg:block">
                <span className="block text-base font-medium text-on-surface">IINONE</span>
                <span className="block text-xs text-on-surface-variant">
                  Certification register
                </span>
              </span>
            </Link>

            <div className="hidden min-w-0 sm:block">
              <MainNav />
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-4">
              <div className="hidden text-right leading-tight md:block">
                <div className="text-sm font-medium text-on-surface">{actor.name}</div>
                <div className="text-xs text-on-surface-variant">
                  {actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}
                </div>
              </div>
              <ActorSwitcher
                actors={actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }))}
                current={actor.id}
              />
            </div>
          </div>

          <div className="border-t border-outline-variant/60 px-4 py-2.5 sm:hidden">
            <MainNav />
          </div>
        </header>

        <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-6 py-12">
          {children}
        </main>

        <footer className="no-print relative z-10 mt-16 px-6 pb-10">
          <div className="mx-auto max-w-7xl rounded-2xl sm:rounded-3xl bg-surface-container px-8 py-7">
            <p className="max-w-3xl text-sm leading-relaxed text-on-surface-variant">
              <span className="mr-2 inline-flex items-center rounded-full bg-secondary-container px-3 py-1 text-xs font-medium uppercase tracking-wider text-on-secondary-container">
                Prototype
              </span>
              No authentication. Durations require verification against controlled copies of the IAF
              mandatory documents.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
