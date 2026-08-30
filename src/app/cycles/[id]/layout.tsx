import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { offers } from "@/lib/workflow";
import { MAIN_PATH, SCHEME_NAMES, STATES, type State } from "@/lib/domain";
import { TransitionBar } from "@/components/TransitionBar";
import { fmtDate, Tag } from "@/components/ui";
import { CycleTabs } from "@/components/CycleTabs";

export default async function CycleLayout({ children, params }: LayoutProps<"/cycles/[id]">) {
  const { id } = await params;

  const [cycle, actor] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        organization: true,
        owner: true,
        forms: true,
        aprs: true,
        proposals: true,
        auditEvents: { include: { team: true, findings: true } },
        reviews: true,
        risks: true,
        certificate: true,
      },
    }),
    currentActor(),
  ]);
  if (!cycle) notFound();

  const list = offers({ cycle, actor }).map((o) => ({
    to: o.transition.to,
    action: o.transition.action,
    blockedBy: o.blockedBy,
    destructive: o.transition.destructive,
  }));

  const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
  const position = MAIN_PATH.indexOf(cycle.state as State);
  const openMajors = cycle.auditEvents
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

  return (
    <div className="space-y-4">
      <header className="panel">
        <div className="flex flex-wrap items-start justify-between gap-4 px-4 pt-4">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <span className="num text-[13px] text-muted">{cycle.reference}</span>
              <Tag pen={cycle.state === "CERTIFIED" ? "green" : "blue"}>
                {STATES[cycle.state as State] ?? cycle.state}
              </Tag>
              {openMajors > 0 && <Tag pen="red">{openMajors} major open</Tag>}
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {cycle.organization.name}
            </h1>
            <p className="mt-0.5 text-[13px] text-muted">
              {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") ||
                "No standards selected"}
              {cycle.organization.country && ` · ${cycle.organization.country}`}
              {cycle.owner && ` · owned by ${cycle.owner.name}`}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-right text-[13px]">
            <dt className="eyebrow text-left">Certified</dt>
            <dd className="num">{fmtDate(cycle.decisionDate)}</dd>
            <dt className="eyebrow text-left">Expires</dt>
            <dd className="num">{fmtDate(cycle.expiryDate)}</dd>
          </dl>
        </div>

        {/* Position on the lifecycle, drawn as a scale rather than a stepper. */}
        {position >= 0 && (
          <div className="mt-4 flex gap-px px-4" aria-label={`Stage ${position + 1} of ${MAIN_PATH.length}`}>
            {MAIN_PATH.map((s, i) => (
              <div
                key={s}
                title={STATES[s]}
                className={`h-1.5 flex-1 ${
                  i < position ? "bg-pen-blue" : i === position ? "bg-ink" : "bg-ground"
                }`}
              />
            ))}
          </div>
        )}

        <div className="mt-4 border-t border-hairline p-4">
          <TransitionBar cycleId={cycle.id} offers={list} />
        </div>
      </header>

      <CycleTabs id={cycle.id} />

      {children}
    </div>
  );
}
