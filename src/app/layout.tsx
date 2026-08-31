import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { currentActor, listActors } from "@/lib/session";
import { ROLES } from "@/lib/domain";
import { ActorSwitcher } from "@/components/ActorSwitcher";
import { MainNav } from "@/components/MainNav";

/*
  Brevo pairs Tomato Grotesk (display) with Inter (UI). Tomato Grotesk is not
  licensed for redistribution, so headings use Space Grotesk — the same wide,
  slightly mechanical grotesk register — and the body keeps Inter exactly.
*/
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const grotesk = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "IINONE Certification Register",
  description: "Certification lifecycle management for an ISO 17021 certification body.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [actor, actors] = await Promise.all([currentActor(), listActors()]);

  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable} h-full`}>
      <body className="relative min-h-full flex flex-col overflow-x-hidden">
        {/*
          Ambient layer. Two washes sitting off-canvas behind everything, so
          the cream ground has some temperature to it instead of reading as
          one dead fill. Decorative only.
        */}
        <div
          className="aura fixed -left-52 -top-56 h-[34rem] w-[34rem] bg-mint-200/60"
          aria-hidden
        />
        <div
          className="aura fixed -right-72 top-[34rem] h-[26rem] w-[26rem] bg-cream-300/70"
          aria-hidden
        />

        {/* Flat, opaque, hairline-bottom — Brevo's bar sits on the page, not over it. */}
        <header className="no-print sticky top-0 z-20 border-b border-outline-variant bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-6">
            <Link
              href="/"
              className="group flex shrink-0 items-center gap-2.5 rounded-lg outline-offset-4"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary font-display text-xs font-bold tracking-tight text-on-primary transition-colors duration-200 group-hover:bg-forest-900">
                IIN
              </span>
              <span className="hidden leading-tight lg:block">
                <span className="block font-display text-[0.9375rem] font-semibold tracking-tight text-on-surface">
                  IINONE
                </span>
                <span className="block text-[0.6875rem] text-on-surface-variant">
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

          <div className="border-t border-outline-variant px-4 py-2.5 sm:hidden">
            <MainNav />
          </div>
        </header>

        <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 px-6 py-10">
          {children}
        </main>

        <footer className="no-print relative z-10 mt-16 px-6 pb-10">
          <div className="mx-auto max-w-7xl rounded-xl border border-outline-variant bg-surface-container px-6 py-5">
            <p className="max-w-3xl text-sm leading-relaxed text-on-surface-variant">
              <span className="mr-2 inline-flex items-center rounded-xs bg-secondary-container px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide text-on-secondary-container">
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
