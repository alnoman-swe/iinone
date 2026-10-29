import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { WorkService } from "api/work/work.service";
import { addMonths, programme } from "@iinone/core/schedule";
import { Empty, fmtDate, PageHeader, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";
import { DUE_STATUSES } from "@iinone/core/domain";
import { AuditNoticesButton } from "@/components/AuditNoticesButton";

export const metadata = { title: "Surveillance schedule" };

const PEN_HEX: Record<string, string> = {
  OVERDUE: "var(--color-pen-red)",
  DUE_SOON: "var(--color-pen-amber)",
  SCHEDULED: "var(--color-pen-blue)",
};

export default async function SchedulePage() {
  const cycles = await api<Data<WorkService["schedule"]>>("/schedule");

  const now = new Date();
  const start = addMonths(now, -6);
  const end = addMonths(now, 18);
  const span = end.getTime() - start.getTime();
  const pct = (d: Date) => ((d.getTime() - start.getTime()) / span) * 100;

  const rows = cycles.map((c) => {
    const stage2 = c.auditEvents.find((a) => a.type === "STAGE2");
    const completed = c.auditEvents
      .filter((a) => a.type === "SURVEILLANCE" && a.actualEnd)
      .map((a) => a.actualEnd!);
    return {
      cycle: c,
      items: programme(c.decisionDate!, { anchor: stage2?.actualEnd ?? undefined, completed, now }),
    };
  });

  const ticks = Array.from({ length: 9 }, (_, i) => addMonths(start, i * 3));

  /* One pass over every derived activity, so the readout cannot disagree with the chart. */
  const counts = { OVERDUE: 0, DUE_SOON: 0, SCHEDULED: 0 } as Record<string, number>;
  for (const r of rows) for (const i of r.items) counts[i.status] = (counts[i.status] ?? 0) + 1;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Surveillance horizon"
        title="Every certified client on one axis"
        lead="Dates are derived from each decision date, so they cannot drift out of step with the record. Anything left of the marked line is already late."
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Clients are written to six months, three months, one month and one week before each surveillance
          and recertification audit falls due, with the agreed days listed. Each notice goes once.
        </p>
        <AuditNoticesButton />
      </div>

      <StatRow>
        <Stat label="Certified clients" value={String(rows.length)} note="On the horizon" />
        <Stat
          label="Overdue"
          value={String(counts.OVERDUE)}
          note="Past the due date"
          tone={counts.OVERDUE > 0 ? "alert" : undefined}
        />
        <Stat label="Due within 60 days" value={String(counts.DUE_SOON)} note="Needs booking now" />
        <Stat label="Scheduled" value={String(counts.SCHEDULED)} note="Further out" />
      </StatRow>

      {rows.length === 0 ? (
        <section className="panel">
          <Empty>No certified clients yet. The horizon fills as decisions are granted.</Empty>
        </section>
      ) : (
        <section className="panel overflow-hidden">
          <div className="panel-head">
            <h2 className="panel-title">24-month view</h2>
            <span className="stamp">6 months back · 18 months forward</span>
          </div>

          <div className="relative overflow-x-auto">
            <div className="min-w-[720px]">
              {/* Axis */}
              <div className="relative h-7 border-b border-outline-variant">
                {ticks.map((t, i) => (
                  <span
                    key={i}
                    className="stamp absolute top-1.5 -translate-x-1/2"
                    style={{ left: `${pct(t)}%` }}
                  >
                    {t.toLocaleDateString("en-GB", { month: "short", year: "2-digit" })}
                  </span>
                ))}
              </div>

              <div className="relative">
                {/* Today */}
                <div
                  className="pointer-events-none absolute inset-y-0 z-10 w-px bg-pen-red"
                  style={{ left: `${pct(now)}%` }}
                  aria-hidden
                />

                {rows.map(({ cycle: c, items }) => (
                  <div
                    key={c.id}
                    className="relative grid grid-cols-[200px_1fr] items-center gap-3 border-b border-outline-variant last:border-b-0"
                  >
                    <Link
                      href={`/cycles/${c.id}`}
                      className="truncate px-6 py-3.5 text-sm font-semibold hover:underline"
                    >
                      {c.organization.name}
                    </Link>

                    <div className="relative h-11">
                      <div className="absolute inset-x-0 top-1/2 h-px bg-hairline" />
                      {items
                        .filter((i) => i.dueDate >= start && i.dueDate <= end)
                        .map((item, i) => (
                          <span
                            key={i}
                            title={`${item.label} — ${fmtDate(item.dueDate)} (${item.rule})`}
                            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                            style={{ left: `${pct(item.dueDate)}%` }}
                          >
                            <span
                              className="block h-2.5 w-2.5 rotate-45"
                              style={{
                                background:
                                  item.type === "EXPIRY" ? "transparent" : PEN_HEX[item.status],
                                border: `1.5px solid ${PEN_HEX[item.status]}`,
                              }}
                              aria-hidden
                            />
                            {/* The marker's colour is its status; say it in words too. */}
                            <span className="sr-only">
                              {item.label}, {fmtDate(item.dueDate)}, {DUE_STATUSES[item.status]}
                            </span>
                          </span>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 border-t border-outline-variant bg-charcoal-25 px-6 py-3">
            <span className="stamp">◆ filled = audit due</span>
            <span className="stamp">◇ hollow = certificate expiry</span>
            <span className="stamp text-pen-red">| today</span>
          </div>
        </section>
      )}

      {rows.map(({ cycle: c, items }) => (
        <section key={c.id} className="panel">
          <div className="panel-head">
            <h2 className="panel-title">{c.organization.name}</h2>
            <span className="stamp">
              {c.certificate?.number} · certified {fmtDate(c.decisionDate)}
            </span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Activity</th>
                <th scope="col">Due</th>
                <th scope="col" className="text-right">Days</th>
                <th scope="col">Status</th>
                <th scope="col">Basis</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => (
                <tr key={i}>
                  <td className="font-sans">{item.label}</td>
                  <td>{fmtDate(item.dueDate)}</td>
                  <td className="text-right">{item.daysRemaining}</td>
                  <td>
                    <Tag pen={STATUS_PEN[item.status] ?? "muted"}>{DUE_STATUSES[item.status as keyof typeof DUE_STATUSES] ?? item.status}</Tag>
                  </td>
                  <td className="font-sans text-xs text-muted">{item.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
