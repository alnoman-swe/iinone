import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { clientTodos } from "@/lib/portal";
import { MAIN_PATH, SCHEME_NAMES, STATES } from "@/lib/domain";
import { Empty, fmtDate, Tag } from "@/components/ui";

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

  return (
    <div className="space-y-8">
      <header>
        <p className="eyebrow">Certification</p>
        <h1 className="page-title mt-1">Your certification</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Everything we hold for your organisation: where each certification stands, what we need
          from you, and the documents issued so far.
        </p>
      </header>

      {cycles.length === 0 ? (
        <section className="panel">
          <Empty>
            Nothing here yet. Once we open a certification for your organisation it will appear on
            this page.
          </Empty>
        </section>
      ) : (
        <ul className="space-y-5">
          {cycles.map((cycle) => {
            const todos = clientTodos(cycle);
            const schemes = (JSON.parse(cycle.schemes) as { standard: string }[]).map(
              (s) => SCHEME_NAMES[s.standard] ?? s.standard,
            );
            const step = MAIN_PATH.indexOf(cycle.state as (typeof MAIN_PATH)[number]);
            const percent = step < 0 ? 100 : Math.round(((step + 1) / MAIN_PATH.length) * 100);

            return (
              <li key={cycle.id}>
                <Link href={`/portal/${cycle.id}`} className="panel panel-interactive block">
                  <div className="panel-head">
                    <div>
                      <h2 className="panel-title">{schemes.join(" · ") || "Certification"}</h2>
                      <span className="num text-xs text-muted">{cycle.reference}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <Tag pen={cycle.certificate?.status === "ACTIVE" ? "green" : "blue"}>
                        {STATES[cycle.state as keyof typeof STATES] ?? cycle.state}
                      </Tag>
                      <ChevronRight size={16} className="text-faint" aria-hidden />
                    </div>
                  </div>

                  <div className="panel-body space-y-4">
                    <div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low"
                        role="img"
                        aria-label={`Progress: ${percent}%`}
                      >
                        <i className="block h-full rounded-full bg-pen-blue" style={{ width: `${percent}%` }} />
                      </div>
                      {cycle.certificate && (
                        <p className="mt-2 text-xs text-muted">
                          Certificate {cycle.certificate.number} · valid to{" "}
                          {fmtDate(cycle.certificate.expiryDate)}
                        </p>
                      )}
                    </div>

                    {todos.length > 0 && (
                      <div className="rounded-lg bg-wash-amber px-4 py-3">
                        <p className="eyebrow text-pen-amber">Action required</p>
                        <ul className="mt-1.5 space-y-1 text-sm">
                          {todos.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
