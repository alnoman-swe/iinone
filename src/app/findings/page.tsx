import Link from "next/link";
import { prisma } from "@/lib/db";
import { AUDIT_TYPES, FINDING_STATES, FINDING_TYPES } from "@/lib/domain";
import { Empty, fmtDate, FINDING_PEN, STATUS_PEN, Tag } from "@/components/ui";

export default async function FindingsPage() {
  const findings = await prisma.finding.findMany({
    where: { status: { not: "CLOSED" } },
    orderBy: [{ type: "asc" }, { dueDate: "asc" }],
    include: {
      auditEvent: { include: { cycle: { include: { organization: true } } } },
    },
  });

  const majors = findings.filter((f) => f.type === "MAJOR");
  const overdue = findings.filter((f) => f.dueDate && f.dueDate < new Date());

  return (
    <div className="space-y-5">
      <header>
        <p className="eyebrow">Corrective action register</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          {findings.length} finding{findings.length === 1 ? "" : "s"} still open
        </h1>
        <p className="mt-2 text-[14px] text-muted">
          {majors.length} major · {overdue.length} past its due date
        </p>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2 className="eyebrow">Open across all clients</h2>
          <span className="stamp">Majors block the certification decision</span>
        </div>
        {findings.length === 0 ? (
          <Empty>Nothing open. Every finding raised has been closed out.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Client</th>
                  <th>Audit</th>
                  <th>Type</th>
                  <th>Clause</th>
                  <th>Finding</th>
                  <th>Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f) => {
                  const late = f.dueDate && f.dueDate < new Date();
                  return (
                    <tr key={f.id} className="hover:bg-paper">
                      <td>{f.reference}</td>
                      <td className="font-sans">
                        <Link
                          href={`/cycles/${f.auditEvent.cycleId}/audits`}
                          className="font-medium hover:underline"
                        >
                          {f.auditEvent.cycle.organization.name}
                        </Link>
                      </td>
                      <td className="font-sans text-[12px] text-muted">
                        {AUDIT_TYPES[f.auditEvent.type as keyof typeof AUDIT_TYPES] ??
                          f.auditEvent.type}
                      </td>
                      <td>
                        <Tag pen={FINDING_PEN[f.type] ?? "muted"}>
                          {FINDING_TYPES[f.type as keyof typeof FINDING_TYPES] ?? f.type}
                        </Tag>
                      </td>
                      <td className="text-[12px]">{f.clause || "—"}</td>
                      <td className="max-w-[420px] font-sans text-[13px]">{f.description}</td>
                      <td className={late ? "text-pen-red" : ""}>{fmtDate(f.dueDate)}</td>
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
