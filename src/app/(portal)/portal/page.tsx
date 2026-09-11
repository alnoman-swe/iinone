import Link from "next/link";
import { redirect } from "next/navigation";
import { CaretRight } from "@/components/icons";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { clientTodos } from "@/lib/portal";
import { SCHEME_NAMES, STATES } from "@/lib/domain";
import { Empty, fmtDate, Tag } from "@/components/ui";

export const metadata = { title: "Your certifications" };

/**
 * The chooser. Most clients hold one certification and never see this page —
 * they are sent straight to it. It earns its place only for a group holding
 * several.
 */
export default async function PortalHome() {
  const actor = await currentActor();

  const cycles = actor.organizationId
    ? await prisma.certificationCycle.findMany({
        where: { organizationId: actor.organizationId },
        include: {
          forms: true,
          proposals: true,
          auditEvents: { include: { findings: true } },
          certificate: true,
        },
        orderBy: { createdAt: "desc" },
      })
    : [];

  if (cycles.length === 1) redirect(`/portal/${cycles[0].id}`);

  return (
    <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 py-14 outline-none">
      <header className="mb-8">
        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-spine font-display text-xs font-bold tracking-tight text-white">
          IIN
        </span>
        <h1 className="page-title mt-5">Your certifications</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Choose a certification to see where it stands and what we need from you.
        </p>
      </header>

      {cycles.length === 0 ? (
        <div className="panel">
          <Empty>
            Nothing here yet. Once we open a certification for your organisation it appears on this
            page.
          </Empty>
        </div>
      ) : (
        <ul className="space-y-3">
          {cycles.map((cycle) => {
            const todos = clientTodos(cycle);
            const schemes = (JSON.parse(cycle.schemes || "[]") as { standard: string }[])
              .map((s) => SCHEME_NAMES[s.standard] ?? s.standard)
              .join(" · ");

            return (
              <li key={cycle.id}>
                <Link href={`/portal/${cycle.id}`} className="panel panel-interactive block px-6 py-5">
                  <div className="flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-semibold">{schemes || "Certification"}</h2>
                      <p className="num mt-0.5 text-xs text-muted">{cycle.reference}</p>
                    </div>
                    <Tag pen={cycle.certificate?.status === "ACTIVE" ? "green" : "blue"}>
                      {STATES[cycle.state as keyof typeof STATES] ?? cycle.state}
                    </Tag>
                    <CaretRight size={16} className="shrink-0 text-faint" aria-hidden />
                  </div>

                  {todos.length > 0 && (
                    <p className="mt-3 border-t border-outline-variant pt-3 text-xs font-medium text-pen-amber">
                      {todos.length} thing{todos.length === 1 ? "" : "s"} waiting on you
                    </p>
                  )}
                  {cycle.certificate && (
                    <p className="mt-3 border-t border-outline-variant pt-3 text-xs text-muted">
                      Certificate {cycle.certificate.number} · valid to{" "}
                      {fmtDate(cycle.certificate.expiryDate)}
                    </p>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
