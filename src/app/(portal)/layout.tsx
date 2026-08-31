import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { currentActor, listActors } from "@/lib/session";
import { isClient } from "@/lib/portal";
import { ActorSwitcher } from "@/components/ActorSwitcher";

/**
 * Client chrome. Deliberately not the registrar's spine: a client is a guest
 * here, sees one organisation's work, and gets no navigation into the register.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  if (!isClient(actor.roles)) redirect("/register");

  const [organization, actors] = await Promise.all([
    actor.organizationId
      ? prisma.organization.findUnique({ where: { id: actor.organizationId } })
      : null,
    listActors(),
  ]);

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <header className="no-print sticky top-0 z-20 border-b border-outline-variant bg-surface-container-low/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-6">
          <Link href="/portal" className="flex items-center gap-2.5 outline-offset-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-spine font-display text-[0.6875rem] font-bold tracking-tight text-white">
              IIN
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[0.9375rem] font-semibold tracking-tight">
                IINONE
              </span>
              <span className="block text-[0.6875rem] text-muted">Client portal</span>
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-4">
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-semibold">{organization?.name ?? "No organisation"}</div>
              <div className="text-[0.6875rem] text-muted">{actor.name}</div>
            </div>
            <ActorSwitcher
              actors={actors.map((a) => ({ id: a.id, name: a.name, roles: a.roles }))}
              current={actor.id}
              className="input h-9 min-h-0 w-40 cursor-pointer py-0 text-[0.8125rem] font-semibold"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>

      <footer className="no-print mx-auto max-w-5xl px-6 pb-10">
        <p className="text-[0.6875rem] leading-relaxed text-faint">
          IINONE is accredited to ISO/IEC 17021-1. Certification decisions are taken independently
          of the audit team. Prototype — no authentication.
        </p>
      </footer>
    </div>
  );
}
