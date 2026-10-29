import Link from "next/link";

import { prisma } from "@/lib/db";
import { AUDIT_STATUSES, AUDIT_TYPES, TEAM_ROLES } from "@iinone/core/domain";
import { Callout, Empty, fmtDate, PageHeader, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Audits" };

const DAY = 86_400_000;

/**
 * Every audit visit the body has committed to, across all clients.
 *
 * The register lists files and the horizon at /schedule forecasts what will
 * fall due; neither of them answers "which visits are actually booked, and who
 * is going". A visit with nobody appointed to it is the classic scheduling
 * failure in this trade, so it is a figure at the top rather than something you
 * find by opening thirty cycles.
 */
export default async function AuditsPage() {
  const events = await prisma.auditEvent.findMany({
    orderBy: [{ plannedStart: "asc" }, { createdAt: "asc" }],
    include: {
      cycle: { select: { id: true, reference: true, organization: { select: { name: true } } } },
      team: { include: { user: { select: { name: true } } } },
      findings: { select: { type: true, status: true } },
    },
  });

  const now = new Date();
  const open = events.filter((e) => e.status !== "COMPLETE");
  const done = events
    .filter((e) => e.status === "COMPLETE")
    .sort((a, b) => (b.actualEnd?.getTime() ?? 0) - (a.actualEnd?.getTime() ?? 0))
    .slice(0, 40);

  const soon = open.filter(
    (e) => e.plannedStart && e.plannedStart.getTime() - now.getTime() < 30 * DAY,
  );
  const unstaffed = open.filter((e) => e.team.length === 0);
  const undated = open.filter((e) => !e.plannedStart);
  const majors = events
    .flatMap((e) => e.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

  const label = (type: string) => AUDIT_TYPES[type as keyof typeof AUDIT_TYPES] ?? type;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Audit visits"
        title={`${open.length} visit${open.length === 1 ? "" : "s"} on the books`}
        lead="Real visits, as planned and as carried out. What will fall due in future is derived from the decision dates — see the surveillance horizon."
        actions={
          <Link href="/schedule" className="btn btn-quiet">
            Surveillance horizon
          </Link>
        }
      />

      <StatRow>
        <Stat label="Planned" value={String(open.length)} note="Not yet reported complete" />
        <Stat label="Within 30 days" value={String(soon.length)} note="Team and dates must be firm" />
        <Stat
          label="No team appointed"
          value={String(unstaffed.length)}
          note="Cannot go ahead"
          tone={unstaffed.length > 0 ? "alert" : undefined}
        />
        <Stat
          label="Majors open"
          value={String(majors)}
          note="Raised at these visits"
          tone={majors > 0 ? "alert" : undefined}
        />
      </StatRow>

      {undated.length > 0 && (
        <Callout
          tone="warn"
          title={`${undated.length} planned visit${undated.length === 1 ? " has" : "s have"} no date agreed`}
        >
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {undated.map((e) => (
              <li key={e.id}>
                <Link href={`/cycles/${e.cycle.id}/audits`} className="text-sm hover:underline">
                  {e.cycle.organization.name} · {label(e.type)}
                </Link>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">Planned and in progress</h2>
          <span className="stamp">Soonest first</span>
        </div>

        {open.length === 0 ? (
          <Empty>
            No visit is planned. Stage 1 is planned once a contract is signed; surveillance falls
            due from the certification decision.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Planned</th>
                  <th scope="col">Client</th>
                  <th scope="col">Visit</th>
                  <th scope="col" className="text-right">Days</th>
                  <th scope="col">Team</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {open.map((e) => {
                  const late = e.plannedStart && e.plannedStart < now;
                  return (
                    <tr key={e.id}>
                      <td className={late ? "text-pen-red" : ""}>
                        {e.plannedStart ? fmtDate(e.plannedStart) : "To be agreed"}
                      </td>
                      <td className="font-sans">
                        <Link
                          href={`/cycles/${e.cycle.id}/audits`}
                          className="font-medium hover:underline"
                        >
                          {e.cycle.organization.name}
                        </Link>
                        <div className="stamp">{e.cycle.reference}</div>
                      </td>
                      <td className="font-sans">{label(e.type)}</td>
                      <td className="text-right">{e.mandays || "—"}</td>
                      <td className="font-sans text-xs">
                        {e.team.length === 0 ? (
                          <span className="text-error">Nobody appointed</span>
                        ) : (
                          e.team
                            .map(
                              (t) =>
                                `${t.user.name} (${TEAM_ROLES[t.role as keyof typeof TEAM_ROLES] ?? t.role})`,
                            )
                            .join(", ")
                        )}
                      </td>
                      <td>
                        <Tag pen={STATUS_PEN[e.status] ?? "muted"}>{AUDIT_STATUSES[e.status as keyof typeof AUDIT_STATUSES] ?? e.status}</Tag>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">Carried out</h2>
          <span className="stamp">Most recent 40</span>
        </div>

        {done.length === 0 ? (
          <Empty>No visit has been reported complete yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Ended</th>
                  <th scope="col">Client</th>
                  <th scope="col">Visit</th>
                  <th scope="col" className="text-right">Days</th>
                  <th scope="col" className="text-right">Findings</th>
                  <th scope="col">Recommendation</th>
                </tr>
              </thead>
              <tbody>
                {done.map((e) => {
                  const openFindings = e.findings.filter((f) => f.status !== "CLOSED").length;
                  return (
                    <tr key={e.id}>
                      <td>{fmtDate(e.actualEnd ?? e.plannedEnd)}</td>
                      <td className="font-sans">
                        <Link
                          href={`/cycles/${e.cycle.id}/audits`}
                          className="font-medium hover:underline"
                        >
                          {e.cycle.organization.name}
                        </Link>
                      </td>
                      <td className="font-sans">{label(e.type)}</td>
                      <td className="text-right">{e.mandays || "—"}</td>
                      <td className={`text-right ${openFindings ? "text-error" : "text-outline"}`}>
                        {e.findings.length === 0
                          ? "—"
                          : `${e.findings.length}${openFindings ? ` · ${openFindings} open` : ""}`}
                      </td>
                      <td className="max-w-[320px] font-sans text-xs text-muted">
                        {e.recommendation || e.conclusion || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
