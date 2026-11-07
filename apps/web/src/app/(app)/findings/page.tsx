import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { WorkService } from "api/work/work.service";
import { AUDIT_TYPES, FINDING_STATES, FINDING_TYPES } from "@iinone/core/domain";
import { Empty, fmtDate, FINDING_PEN, PageHeader, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Findings" };

export default async function FindingsPage() {
  const findings = await api<Data<WorkService["findings"]>>("/findings");

  const majors = findings.filter((f) => f.type === "MAJOR");
  const overdue = findings.filter((f) => f.dueDate && f.dueDate < new Date());

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Corrective action register"
        title={`${findings.length} finding${findings.length === 1 ? "" : "s"} still open`}
        lead="Raised at audit and tracked to closure. A major left open blocks the certification decision for that cycle."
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
          <span className="stamp">Majors block the certification decision</span>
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
                  const late = f.dueDate && f.dueDate < new Date();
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
