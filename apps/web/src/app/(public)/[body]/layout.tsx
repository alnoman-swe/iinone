import Link from "next/link";

import { api, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";

/**
 * The front door.
 *
 * Deliberately outside `(app)`: whoever is here has a link and nothing else —
 * no cookie, no role, no way to wander into the register. It carries the
 * certification body's own identity rather than the product's chrome, because
 * these pages are the first thing a prospect sees of them.
 */
export default async function PublicLayout({ children, params }: LayoutProps<"/[body]">) {
  const { body } = await params;
  const { issuer } = await api<Data<AppointmentsService["publicBody"]>>(`/public/${body}`);

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="border-b border-outline-variant bg-surface-container">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5 outline-offset-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-spine font-display text-[0.6875rem] font-bold tracking-tight text-mint-300">
              IIN
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[0.9375rem] font-semibold tracking-tight">
                {issuer.name}
              </span>
              <span className="stamp block">{issuer.accreditation}</span>
            </span>
          </Link>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 outline-none">
        {children}
      </main>

      <footer className="border-t border-outline-variant px-6 py-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <p className="stamp whitespace-normal">
            {issuer.legalName || issuer.name}
            {issuer.registrations && ` · ${issuer.registrations}`}
          </p>
          {issuer.contact && <p className="stamp whitespace-normal">{issuer.contact}</p>}
          <span className="flex gap-4">
            <Link href={`/${body}/verify`} className="stamp hover:text-ink">
              Verify a certificate
            </Link>
            <Link href={`/${body}/feedback`} className="stamp hover:text-ink">
              Appeals and complaints
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
