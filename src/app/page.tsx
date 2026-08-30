import Link from "next/link";
import { prisma } from "@/lib/db";
import { MAIN_PATH, SCHEME_NAMES, STATES, type State } from "@/lib/domain";
import { nextDue } from "@/lib/schedule";
import { fmtDate, fmtMoney, STATUS_PEN, Tag } from "@/components/ui";
import { NewCycleForm } from "@/components/NewCycleForm";

export default async function RegisterPage() {
  const cycles = await prisma.certificationCycle.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      organization: true,
      certificate: true,
      owner: true,
      auditEvents: { include: { findings: true } },
    },
  });

  const rows = cycles.map((c) => {
    const stage2 = c.auditEvents.find((a) => a.type === "STAGE2");
    const surveillances = c.auditEvents.filter((a) => a.type === "SURVEILLANCE" && a.actualEnd);
    return {
      cycle: c,
      openMajors: c.auditEvents
        .flatMap((a) => a.findings)
        .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length,
      due: nextDue(c.decisionDate, {
        anchor: stage2?.actualEnd ?? undefined,
        completed: surveillances.map((s) => s.actualEnd!),
      }),
    };
  });

  const counts = new Map<string, number>();
  for (const c of cycles) counts.set(c.state, (counts.get(c.state) ?? 0) + 1);
  const attention = rows.filter((r) => r.openMajors > 0 || r.due?.status === "OVERDUE");

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Certification body register</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            {cycles.length} cycle{cycles.length === 1 ? "" : "s"} on the books
          </h1>
        </div>
        <NewCycleForm />
      </header>

      {/* The lifecycle drawn as a scale, with the population sitting on it. */}
      <section className="panel overflow-hidden">
        <div className="panel-head">
          <h2 className="eyebrow">Lifecycle position</h2>
          <span className="stamp">Lead → certified</span>
        </div>
        <ol className="flex overflow-x-auto">
          {MAIN_PATH.map((s, i) => {
            const n = counts.get(s) ?? 0;
            return (
              <li
                key={s}
                className={`min-w-[92px] flex-1 border-r border-hairline px-3 py-2.5 last:border-r-0 ${
                  n > 0 ? "bg-panel" : "bg-paper"
                }`}
              >
                <div className="stamp">{String(i + 1).padStart(2, "0")}</div>
                <div
                  className={`num mt-0.5 text-xl ${n > 0 ? "text-ink" : "text-faint"}`}
                >
                  {n}
                </div>
                <div className="mt-0.5 text-[11px] leading-tight text-muted">{STATES[s]}</div>
              </li>
            );
          })}
        </ol>
      </section>

      {attention.length > 0 && (
        <section className="panel border-pen-red">
          <div className="panel-head">
            <h2 className="eyebrow text-pen-red">Needs attention</h2>
            <span className="stamp">{attention.length} cycle(s)</span>
          </div>
          <ul className="divide-y divide-hairline">
            {attention.map(({ cycle, openMajors, due }) => (
              <li key={cycle.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
                <Link href={`/cycles/${cycle.id}`} className="text-sm font-medium hover:underline">
                  {cycle.organization.name}
                </Link>
                {openMajors > 0 && (
                  <span className="text-[13px] text-pen-red">
                    {openMajors} major non-conformity{openMajors === 1 ? "" : "ies"} open
                  </span>
                )}
                {due?.status === "OVERDUE" && (
                  <span className="text-[13px] text-pen-red">
                    {due.label} overdue by {Math.abs(due.daysRemaining)} days
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="eyebrow">All cycles</h2>
          <span className="stamp">ISO 17021-1 §8.5 register</span>
        </div>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Client</th>
                <th>Standards</th>
                <th>State</th>
                <th>Next activity</th>
                <th className="text-right">Majors</th>
                <th className="text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ cycle: c, openMajors, due }) => {
                const schemes: { scheme: string }[] = JSON.parse(c.schemes || "[]");
                return (
                  <tr key={c.id} className="hover:bg-paper">
                    <td>
                      <Link href={`/cycles/${c.id}`} className="font-medium hover:underline">
                        {c.reference}
                      </Link>
                    </td>
                    <td className="font-sans">
                      <div className="font-medium">{c.organization.name}</div>
                      <div className="stamp">{c.organization.sector}</div>
                    </td>
                    <td className="font-sans text-[12px]">
                      {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") || "—"}
                    </td>
                    <td>
                      <Tag pen={c.state === "CERTIFIED" ? "green" : "blue"}>
                        {STATES[c.state as State] ?? c.state}
                      </Tag>
                    </td>
                    <td className="font-sans text-[12px]">
                      {due ? (
                        <span className={due.status === "OVERDUE" ? "text-pen-red" : ""}>
                          {due.label} · {fmtDate(due.dueDate)}
                        </span>
                      ) : (
                        <span className="text-faint">Not yet certified</span>
                      )}
                    </td>
                    <td className={`text-right ${openMajors ? "text-pen-red" : "text-faint"}`}>
                      {openMajors || "—"}
                    </td>
                    <td className="text-right">{fmtMoney(c.estimatedValue)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
