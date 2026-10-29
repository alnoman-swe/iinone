import Link from "next/link";

import { prisma } from "@/lib/db";
import { SCHEME_NAMES, STATES, type State } from "@iinone/core/domain";
import { nextDue } from "@/lib/schedule";
import { Empty, fmtDate, fmtMoney, Tag } from "@/components/ui";

export const metadata = { title: "Client certifications" };

/** Every file this client has ever had, live or closed. */
export default async function ClientCycles({ params }: PageProps<"/clients/[id]/cycles">) {
  const { id } = await params;

  const cycles = await prisma.certificationCycle.findMany({
    where: { organizationId: id },
    orderBy: { createdAt: "desc" },
    include: {
      owner: { select: { name: true } },
      certificate: true,
      stage: { select: { name: true } },
      auditEvents: { include: { findings: true } },
    },
  });

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Certifications</h2>
        <span className="stamp">{cycles.length} on file</span>
      </div>

      {cycles.length === 0 ? (
        <Empty>
          Nothing opened for this client yet. Use <strong>Open a certification</strong> above to
          start one — it lands on the sales board as a lead.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Standards</th>
                <th scope="col">State</th>
                <th scope="col">Sales column</th>
                <th scope="col">Owner</th>
                <th scope="col">Next activity</th>
                <th scope="col" className="text-right">Majors</th>
                <th scope="col" className="text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {cycles.map((c) => {
                const schemes: { scheme: string }[] = JSON.parse(c.schemes || "[]");
                const stage2 = c.auditEvents.find((a) => a.type === "STAGE2");
                const due = nextDue(c.decisionDate, {
                  anchor: stage2?.actualEnd ?? undefined,
                  completed: c.auditEvents
                    .filter((a) => a.type === "SURVEILLANCE" && a.actualEnd)
                    .map((a) => a.actualEnd!),
                });
                const majors = c.auditEvents
                  .flatMap((a) => a.findings)
                  .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/cycles/${c.id}`} className="font-medium text-primary hover:underline">
                        {c.reference}
                      </Link>
                      {c.certificate && <div className="stamp">{c.certificate.number}</div>}
                    </td>
                    <td className="text-on-surface-variant">
                      {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") || "—"}
                    </td>
                    <td>
                      <Tag pen={c.state === "CERTIFIED" ? "green" : "blue"}>
                        {STATES[c.state as State] ?? c.state}
                      </Tag>
                    </td>
                    <td className="text-on-surface-variant">{c.stage?.name ?? "—"}</td>
                    <td className="text-on-surface-variant">{c.owner?.name ?? "—"}</td>
                    <td className="text-on-surface-variant">
                      {due ? (
                        <span className={due.status === "OVERDUE" ? "font-medium text-error" : ""}>
                          {due.label} · {fmtDate(due.dueDate)}
                        </span>
                      ) : (
                        <span className="text-outline">Not yet certified</span>
                      )}
                    </td>
                    <td className={`text-right font-medium ${majors ? "text-error" : "text-outline"}`}>
                      {majors || "—"}
                    </td>
                    <td className="text-right">{fmtMoney(c.estimatedValue)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
