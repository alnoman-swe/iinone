import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono, Spectral } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { currentActor, listActors } from "@/lib/session";
import { ROLES } from "@/lib/domain";
import { ActorSwitcher } from "@/components/ActorSwitcher";

const sans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});
const mono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});
const serif = Spectral({
  variable: "--font-spectral",
  subsets: ["latin"],
  weight: ["400", "600"],
});

export const metadata: Metadata = {
  title: "GRS Certification Register",
  description: "Certification lifecycle management for an ISO 17021 certification body.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [actor, actors] = await Promise.all([currentActor(), listActors()]);

  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${serif.variable} h-full`}>
      <body className="min-h-full flex flex-col">
        <header className="no-print sticky top-0 z-20 border-b border-rule bg-paper/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1400px] items-center gap-4 px-5 py-2.5">
            <Link href="/" className="flex items-baseline gap-2.5 shrink-0">
              <span className="font-mono text-[15px] font-semibold tracking-[0.18em]">GRS</span>
              <span className="h-3.5 w-px bg-rule" aria-hidden />
              <span className="eyebrow">Certification Register</span>
            </Link>

            <nav className="ml-2 hidden items-center gap-1 text-[13px] sm:flex">
              <Link className="px-2 py-1 text-muted hover:text-ink" href="/">
                Register
              </Link>
              <Link className="px-2 py-1 text-muted hover:text-ink" href="/schedule">
                Surveillance
              </Link>
              <Link className="px-2 py-1 text-muted hover:text-ink" href="/findings">
                Findings
              </Link>
            </nav>

            <div className="ml-auto flex items-center gap-3">
              <div className="hidden text-right leading-tight md:block">
                <div className="text-[13px] font-medium">{actor.name}</div>
                <div className="stamp">
                  {actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}
                </div>
              </div>
              <ActorSwitcher
                actors={actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }))}
                current={actor.id}
              />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-5 py-6">{children}</main>

        <footer className="no-print border-t border-rule px-5 py-3">
          <div className="mx-auto max-w-[1400px] stamp">
            Prototype · no authentication · durations require verification against controlled copies
            of the IAF mandatory documents
          </div>
        </footer>
      </body>
    </html>
  );
}
