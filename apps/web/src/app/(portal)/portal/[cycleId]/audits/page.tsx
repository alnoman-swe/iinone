import Link from "next/link";
import { notFound } from "next/navigation";
import { ClockCountdown, MapPin } from "@/components/icons";

import { requireClientCycle } from "@/lib/portal-server";
import { AUDIT_STATUSES, AUDIT_TYPES, PLAN_STATUSES, TEAM_ROLES } from "@iinone/core/domain";
import { AUDIT_PLAN_KEY, planStatus } from "@iinone/core/workflow";
import { PortalPlanAnswer } from "@/components/PortalPlanAnswer";
import { daySpan } from "@iinone/core/audit-reminders";
import { Callout, Empty, fmtDay, Tag, fmtDateIn } from "@/components/ui";

export const metadata = { title: "Audits" };

export default async function PortalAudits({ params }: PageProps<"/portal/[cycleId]/audits"> ) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();

  const audits = [...loaded.cycle.auditEvents].sort(
    (a, b) => (a.plannedStart?.getTime() ?? 0) - (b.plannedStart?.getTime() ?? 0),
  );

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Audits</h2>
      </div>

      {audits.length === 0 ? (
        <Empty>
          No audit is scheduled yet. We agree dates with you before anything is booked.
        </Empty>
      ) : (
        <ul className="divide-y divide-outline-variant">
          {audits.map((a) => (
            <li key={a.id} className="px-6 py-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-sm font-semibold">
                  {AUDIT_TYPES[a.type as keyof typeof AUDIT_TYPES] ?? a.type}
                </h3>
                <Tag pen={a.status === "COMPLETE" ? "green" : "blue"}>
                  {AUDIT_STATUSES[a.status as keyof typeof AUDIT_STATUSES] ?? a.status}
                </Tag>
                <span className="ml-auto flex items-center gap-1.5 text-xs text-muted">
                  <ClockCountdown size={13} aria-hidden />
                  {a.plannedStart ? fmtDay(a.plannedStart, false) : "Dates to be agreed"}
                  {a.plannedEnd && a.plannedEnd.getTime() !== a.plannedStart?.getTime() && ` – ${fmtDay(a.plannedEnd, false)}`}
                </span>
              </div>

              <dl className="mt-3 grid gap-4 sm:grid-cols-3">
                <div>
                  <dt className="eyebrow mb-1">Audit days</dt>
                  <dd className="num text-sm">{daySpan(a.days)?.total ?? (a.mandays || "—")}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="eyebrow mb-1">Audit team</dt>
                  <dd className="text-sm">
                    {a.team.length > 0 ? (
                      <ul className="space-y-0.5">
                        {a.team.map((t) => (
                          <li key={t.id}>
                            {t.user.name}
                            <span className="text-muted">
                              {" "}
                              · {TEAM_ROLES[t.role as keyof typeof TEAM_ROLES] ?? t.role}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-faint">Not yet assigned</span>
                    )}
                  </dd>
                </div>
              </dl>

              {a.days.length > 0 && (
                <div className="mt-4 border-t border-outline-variant pt-3">
                  <p className="eyebrow mb-1">When and where</p>
                  <p className="help mb-2">
                    Audit days need not run back to back; the team may visit other locations in between.
                  </p>
                  <ul className="divide-y divide-outline-variant text-sm">
                    {a.days.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
                        <span className="num w-36 shrink-0">{fmtDay(d.date)}</span>
                        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted">
                          <MapPin size={13} aria-hidden />
                          {d.site?.name ?? "Remote"}
                        </span>
                        <span className="num shrink-0 text-muted">
                          {d.days} day{d.days === 1 ? "" : "s"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <PlanBlock
                visit={a}
                zone={loaded.actor.zone}
                planHref={(() => {
                  const plan = loaded.cycle.forms.find((f) => f.templateKey === AUDIT_PLAN_KEY && f.scope === a.id && f.submittedAt);
                  return plan ? `/portal/${cycleId}/documents/${plan.id}` : null;
                })()}
              />

              {a.conclusion && (
                <div className="mt-4 border-t border-outline-variant pt-3">
                  <p className="eyebrow mb-1">Conclusion</p>
                  <p className="text-sm leading-relaxed">{a.conclusion}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const PEN = { NOT_NEEDED: "muted", NOT_SENT: "muted", AWAITING_CLIENT: "amber", OBJECTED: "red", AGREED: "green" } as const;

/** The plan for one visit, and the client's answer to it (ISO 17021-1 §9.2.3). */
function PlanBlock({
  visit,
  planHref,
  zone,
}: {
  zone: string;
  visit: {
    id: string;
    type: string;
    status: string;
    planSentAt: Date | null;
    planAgreedAt: Date | null;
    planObjectedAt: Date | null;
    planObjection: string;
  };
  planHref: string | null;
}) {
  const status = planStatus(visit);
  if (status === "NOT_NEEDED" || status === "NOT_SENT") return null;
  const awaiting = visit.status !== "COMPLETE" && (status === "AWAITING_CLIENT" || status === "OBJECTED");
  return (
    <div className="mt-4 border-t border-outline-variant pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="eyebrow">Audit plan</p>
        <Tag pen={PEN[status]}>{status === "AWAITING_CLIENT" ? "Waiting for your agreement" : PLAN_STATUSES[status]}</Tag>
        {visit.planAgreedAt && <span className="stamp">Agreed {fmtDateIn(visit.planAgreedAt, zone)}</span>}
        {planHref && (
          <Link href={planHref} className="btn btn-quiet btn-sm ml-auto">
            Read the plan
          </Link>
        )}
      </div>
      {status === "AWAITING_CLIENT" && visit.status !== "COMPLETE" && (
        <p className="help mt-2">
          The plan sets out what the audit covers, the timetable and the team. Please agree it, or tell us what needs to
          change. You may object to any member of the audit team.
        </p>
      )}
      {status === "OBJECTED" && (
        <Callout tone="warn">
          You objected on {fmtDateIn(visit.planObjectedAt, zone)}: &ldquo;{visit.planObjection}&rdquo;. We will consider it and
          send you a revised plan, or explain why it stands.
        </Callout>
      )}
      {awaiting && <PortalPlanAnswer eventId={visit.id} objected={status === "OBJECTED"} />}
    </div>
  );
}
