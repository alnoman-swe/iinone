import Link from "next/link";
import { prisma } from "@/lib/db";
import { MAIN_PATH, SCHEME_NAMES, STATES, type State } from "@iinone/core/domain";
import { nextDue } from "@/lib/schedule";
import { Callout, fmtDate, fmtMoney, PageHeader, Stat, StatRow, Tag } from "@/components/ui";
import { NewCycleForm } from "@/components/NewCycleForm";

export const metadata = { title: "Certifications" };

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

  const certified = cycles.filter((c) => c.state === "CERTIFIED").length;
  const majors = rows.reduce((n, r) => n + r.openMajors, 0);
  const value = cycles.reduce((n, c) => n + c.estimatedValue, 0);

  /*
    Colour is spent on the one figure that can be wrong. The rest read as ink,
    so the eye goes to the exception rather than to four competing accents.
  */
  const stats = [
    { label: "On the books", value: String(cycles.length), note: "Cycles at any stage" },
    { label: "Certified", value: String(certified), note: "Live certificates" },
    { label: "Majors open", value: String(majors), note: "Block the decision", alert: majors > 0 },
    { label: "Portfolio", value: fmtMoney(value), note: "Estimated contract value" },
  ] as const;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Certification body register"
        title={`${cycles.length} cycle${cycles.length === 1 ? "" : "s"} on the books`}
        lead="Every client from first enquiry to issued certificate, on one register. Dates derive from the decision date, so the programme cannot drift out of step with the record."
        actions={<NewCycleForm trigger="btn" />}
      />

      <StatRow>
        {stats.map((s) => (
          <Stat
            key={s.label}
            label={s.label}
            value={s.value}
            note={s.note}
            tone={"alert" in s && s.alert ? "alert" : undefined}
          />
        ))}
      </StatRow>

      {attention.length > 0 && (
        <Callout
          tone="danger"
          title={`${attention.length} cycle${attention.length === 1 ? "" : "s"} blocked or past a due date`}
        >
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {attention.map(({ cycle, openMajors, due }) => (
              <li key={cycle.id}>
                <Link
                  href={`/cycles/${cycle.id}`}
                  className="block rounded-lg border border-error/20 bg-surface-container px-4 py-3 transition-colors duration-150 hover:border-error/50"
                >
                  <div className="font-semibold text-ink">{cycle.organization.name}</div>
                  <div className="mt-0.5 space-y-0.5 text-xs text-error">
                    {openMajors > 0 && (
                      <div>
                        {openMajors} major non-conformity{openMajors === 1 ? "" : "ies"} open
                      </div>
                    )}
                    {due?.status === "OVERDUE" && (
                      <div>
                        {due.label} overdue by {Math.abs(due.daysRemaining)} days
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      {/*
        The lifecycle as a row of tonal chips. The left-to-right order already
        carries the sequence, so the step numbers and the density bars that
        used to sit here were saying the same thing three times over.
      */}
      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">Lifecycle position</h2>
          <span className="stamp">Lead → certified</span>
        </div>
        <ol className="flex gap-2 overflow-x-auto px-6 pb-6">
          {MAIN_PATH.map((s) => {
            const n = counts.get(s) ?? 0;
            return (
              <li
                key={s}
                className={`min-w-[8.5rem] flex-1 rounded-lg border px-4 py-3.5 transition-colors duration-150 ${
                  n > 0
                    ? "border-forest-300 bg-secondary-container text-on-secondary-container"
                    : "border-outline-variant bg-surface text-outline"
                }`}
              >
                <div className="num text-2xl font-semibold">{n}</div>
                <div className="mt-1 text-xs leading-snug">{STATES[s]}</div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">All cycles</h2>
          <span className="stamp">ISO 17021-1 §8.5 register</span>
        </div>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Client</th>
                <th scope="col">Standards</th>
                <th scope="col">State</th>
                <th scope="col">Next activity</th>
                <th scope="col" className="text-right">Majors</th>
                <th scope="col" className="text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ cycle: c, openMajors, due }) => {
                const schemes: { scheme: string }[] = JSON.parse(c.schemes || "[]");
                return (
                  <tr key={c.id}>
                    <td>
                      <Link
                        href={`/cycles/${c.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {c.reference}
                      </Link>
                    </td>
                    <td>
                      <div className="font-medium">{c.organization.name}</div>
                      <div className="stamp">{c.organization.sector}</div>
                    </td>
                    <td className="text-on-surface-variant">
                      {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") || "—"}
                    </td>
                    <td>
                      <Tag pen={c.state === "CERTIFIED" ? "green" : "blue"}>
                        {STATES[c.state as State] ?? c.state}
                      </Tag>
                    </td>
                    <td className="text-on-surface-variant">
                      {due ? (
                        <span className={due.status === "OVERDUE" ? "font-medium text-error" : ""}>
                          {due.label} · {fmtDate(due.dueDate)}
                        </span>
                      ) : (
                        <span className="text-outline">Not yet certified</span>
                      )}
                    </td>
                    <td
                      className={`text-right font-medium ${
                        openMajors ? "text-error" : "text-outline"
                      }`}
                    >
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
