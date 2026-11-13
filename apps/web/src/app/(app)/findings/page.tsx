import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { WorkService } from "api/work/work.service";
import { AUDIT_TYPES, FINDING_STATES, FINDING_TYPES } from "@iinone/core/domain";
import { Empty, fmtDate, FINDING_PEN, PageHeader, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";
import { todayIn } from "@iinone/core/timezone";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Findings" };

export default async function FindingsPage() {
  const { bodyZone } = await currentActor();
  const findings = await api<Data<WorkService["findings"]>>("/findings");

  const majors = findings.filter((f) => f.type === "MAJOR");
  // Due dates are calendar dates: late from the day after, at the office's midnight.
  const today = todayIn(bodyZone);
  const overdue = findings.filter((f) => f.dueDate && f.dueDate < today);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Corrective action register"
        title="Findings"
        lead={`${findings.length} open. A major left open blocks the certification decision.`}
      />

      <StatRow>
        <Stat label="Open" value={String(findings.length)} note="Across every client" />
        <Stat
          label="Major"
          value={String(majors.length)}
          note="Block the decision"
          tone={majors.length > 0 ? "alert" : undefined}
        />
        <Stat
          label="Overdue"
          value={String(overdue.length)}
          note="Past the response date"
          tone={overdue.length > 0 ? "alert" : undefined}
        />
        <Stat
          label="Minor & OFI"
          value={String(findings.length - majors.length)}
          note="Do not block issue"
        />
      </StatRow>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Open across all clients</h2>
        </div>
        {findings.length === 0 ? (
          <Empty>Nothing open. Every finding raised has been closed out.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Client</th>
                  <th scope="col">Type</th>
                  <th scope="col">Clause</th>
                  <th scope="col">Finding</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f) => {
                  const late = f.dueDate && f.dueDate < today;
                  return (
                    <tr key={f.id}>
                      <td className="whitespace-nowrap">
                        {f.reference}
                        <span className="mt-0.5 block font-sans text-xs text-muted">
                          {AUDIT_TYPES[f.auditEvent.type as keyof typeof AUDIT_TYPES] ??
                            f.auditEvent.type}
                        </span>
                      </td>
                      <td className="min-w-[10rem] font-sans">
                        <Link
                          href={`/cycles/${f.auditEvent.cycleId}/audits`}
                          className="font-medium hover:underline"
                        >
                          {f.auditEvent.cycle.organization.name}
                        </Link>
                      </td>
                      <td>
                        <Tag pen={FINDING_PEN[f.type] ?? "muted"}>
                          {FINDING_TYPES[f.type as keyof typeof FINDING_TYPES] ?? f.type}
                        </Tag>
                      </td>
                      <td className="min-w-[6.5rem] text-xs">{f.clause || "—"}</td>
                      <td className="min-w-[14rem] max-w-[420px] font-sans text-sm">{f.description}</td>
                      <td className={`whitespace-nowrap ${late ? "text-pen-red" : ""}`}>{fmtDate(f.dueDate)}</td>
                      <td>
                        <Tag pen={STATUS_PEN[f.status] ?? "muted"}>
                          {FINDING_STATES[f.status as keyof typeof FINDING_STATES] ?? f.status}
                        </Tag>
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
