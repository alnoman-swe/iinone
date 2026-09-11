import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "@/components/icons";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { clientTodos } from "@/lib/portal";
import { reachedAt } from "@/lib/workflow";
import { fmtDate, Stat, StatRow } from "@/components/ui";
import { Journey } from "@/components/Journey";
import { ProposalDecision } from "@/components/PortalForms";

export const metadata = { title: "Overview" };

/** Where am I, what happens next, and what is waiting on me. Nothing else. */
export default async function PortalOverview({ params }: PageProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const reached = reachedAt(
    await prisma.auditLog.findMany({
      where: { cycleId, toState: { not: "" } },
      select: { toState: true, at: true },
    }),
  );
  const todos = clientTodos(cycle);
  const liveProposal = cycle.proposals.find((p) => p.status === "SENT");
  const openFindings = cycle.auditEvents.flatMap((a) => a.findings).filter((f) => f.status === "OPEN");
  const nextAudit = cycle.auditEvents
    .filter((a) => a.plannedStart && a.status !== "COMPLETE")
    .sort((a, b) => a.plannedStart!.getTime() - b.plannedStart!.getTime())[0];

  return (
    <div className="space-y-7">
      <StatRow>
        <Stat
          label="Certificate"
          value={cycle.certificate?.status === "ACTIVE" ? "Live" : "—"}
          note={
            cycle.certificate
              ? `Expires ${fmtDate(cycle.certificate.expiryDate)}`
              : "Issued after the certification decision"
          }
        />
        <Stat
          label="Next audit"
          value={nextAudit?.plannedStart ? fmtDate(nextAudit.plannedStart) : "—"}
          note={nextAudit ? nextAudit.type.replace("_", " ").toLowerCase() : "None scheduled yet"}
        />
        <Stat
          label="Open findings"
          value={openFindings.length}
          tone={openFindings.length > 0 ? "alert" : undefined}
          note={openFindings.length ? "Awaiting your response" : "Nothing outstanding"}
        />
        <Stat
          label="Sites in scope"
          value={cycle.organization.sites.filter((s) => !s.temporary).length}
          note={`${cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees`}
        />
      </StatRow>

      {todos.length > 0 && (
        <section className="panel border-l-4 border-l-pen-amber">
          <div className="panel-head">
            <h2 className="panel-title">What we need from you</h2>
          </div>
          <ul className="divide-y divide-outline-variant">
            {todos.map((t) => (
              <li key={t.label} className="flex items-center gap-4 px-6 py-3.5">
                <span className="flex-1 text-sm">{t.label}</span>
                <Link href={`/portal/${cycle.id}/${t.section}`} className="btn btn-sm">
                  {t.cta} <ArrowRight size={14} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {liveProposal && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Your proposal</h2>
            <span className="stamp">Awaiting your decision</span>
          </div>
          <ProposalDecision
            proposal={{
              id: liveProposal.id,
              version: liveProposal.version,
              total: liveProposal.total,
              currency: liveProposal.currency,
              validUntil: liveProposal.validUntil?.toISOString() ?? null,
            }}
          />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Your journey to certification</h2>
          </div>
          <div className="panel-body">
            <Journey state={cycle.state} reached={reached} />
          </div>
        </section>

        <section className="panel h-fit">
          <div className="panel-head">
            <h2 className="panel-title">Scope</h2>
            <span className="stamp">As it appears on the certificate</span>
          </div>
          <div className="panel-body space-y-5">
            <p className="text-sm leading-relaxed">
              {cycle.scopeStatement || (
                <span className="text-faint">
                  Your scope statement is drafted with you during application review.
                </span>
              )}
            </p>
            <dl className="grid grid-cols-2 gap-4 border-t border-outline-variant pt-4 text-sm">
              <div>
                <dt className="eyebrow mb-1">Certified since</dt>
                <dd>{cycle.decisionDate ? fmtDate(cycle.decisionDate) : "—"}</dd>
              </div>
              <div>
                <dt className="eyebrow mb-1">Valid until</dt>
                <dd>{cycle.expiryDate ? fmtDate(cycle.expiryDate) : "—"}</dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </div>
  );
}
