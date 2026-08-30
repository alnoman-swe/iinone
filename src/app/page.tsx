import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { MAIN_PATH, SCHEME_NAMES, STATES, type State } from "@/lib/domain";
import { nextDue } from "@/lib/schedule";
import { fmtDate, fmtMoney, Tag } from "@/components/ui";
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

  const certified = cycles.filter((c) => c.state === "CERTIFIED").length;
  const majors = rows.reduce((n, r) => n + r.openMajors, 0);
  const value = cycles.reduce((n, c) => n + c.estimatedValue, 0);

  /*
    Colour is spent on the one figure that can be wrong. The rest read as
    on-surface, so the eye goes to the exception rather than to four competing
    accents.
  */
  const stats = [
    { label: "On the books", value: String(cycles.length), tone: "text-on-surface" },
    { label: "Certified", value: String(certified), tone: "text-on-surface" },
    { label: "Majors open", value: String(majors), tone: majors > 0 ? "text-error" : "text-on-surface" },
    { label: "Portfolio", value: fmtMoney(value), tone: "text-on-surface" },
  ];

  return (
    <div className="space-y-8">
      {/*
        Hero. One extra-large tonal container carrying the headline and the
        readout together, so the page opens with a single object instead of a
        poster followed by a separate row of tiles.
      */}
      <section className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-surface-container px-6 py-10 sm:px-10 sm:py-14">
        <div
          className="aura -right-24 -top-32 h-[26rem] w-[26rem] bg-primary-container"
          aria-hidden
        />
        <div
          className="aura -bottom-40 left-1/3 h-72 w-72 bg-tertiary-container"
          aria-hidden
        />

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-8">
          <div className="max-w-2xl">
            <p className="eyebrow">Certification body register</p>
            <h1 className="mt-4 text-4xl leading-tight sm:text-headline-large">
              {cycles.length} cycle{cycles.length === 1 ? "" : "s"} on the books
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-on-surface-variant">
              Every client from first enquiry to issued certificate, on one register. Dates derive
              from the decision date, so the programme cannot drift out of step with the record.
            </p>
          </div>

          <NewCycleForm trigger="btn btn-lg" />
        </div>

        {/* Nested cards: a lighter surface stepping back up out of the container. */}
        <dl className="relative z-10 mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <div
              key={s.label}
              className="rounded-2xl bg-surface px-6 py-5 shadow-sm transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] hover:shadow-md"
            >
              <dd className={`num text-3xl font-medium ${s.tone}`}>{s.value}</dd>
              <dt className="mt-1.5 text-sm text-on-surface-variant">{s.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      {attention.length > 0 && (
        <section className="reveal rounded-2xl sm:rounded-3xl bg-error-container px-6 py-7 sm:px-8">
          <div className="flex items-center gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-error text-on-error">
              <TriangleAlert size={22} strokeWidth={2} aria-hidden />
            </span>
            <div>
              <h2 className="text-xl text-on-error-container">Needs attention</h2>
              <p className="mt-0.5 text-sm text-on-error-container/80">
                {attention.length} cycle{attention.length === 1 ? "" : "s"} blocked or past a due
                date
              </p>
            </div>
          </div>

          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {attention.map(({ cycle, openMajors, due }) => (
              <li key={cycle.id}>
                <Link
                  href={`/cycles/${cycle.id}`}
                  className="block rounded-2xl bg-surface px-5 py-4 shadow-sm transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] hover:scale-[1.02] hover:shadow-md active:scale-[0.99]"
                >
                  <div className="font-medium">{cycle.organization.name}</div>
                  <div className="mt-1 space-y-0.5 text-sm text-error">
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
        </section>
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
        <ol className="flex gap-3 overflow-x-auto px-7 pb-7">
          {MAIN_PATH.map((s) => {
            const n = counts.get(s) ?? 0;
            return (
              <li
                key={s}
                className={`min-w-[8.5rem] flex-1 rounded-2xl px-5 py-4 transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${
                  n > 0
                    ? "bg-secondary-container text-on-secondary-container hover:scale-[1.03] hover:shadow-md"
                    : "bg-surface-container-low text-outline"
                }`}
              >
                <div className="num text-2xl font-medium">{n}</div>
                <div className="mt-1.5 text-xs leading-snug">{STATES[s]}</div>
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
