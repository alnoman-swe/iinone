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
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-surface-container px-7 py-8 sm:px-10">
        <div className="aura -right-32 -top-40 h-96 w-96 bg-primary-container" aria-hidden />

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num text-xs tracking-[0.08em] text-on-surface-variant">
                {cycle.reference}
              </span>
              <Tag pen={cycle.state === "CERTIFIED" ? "green" : "blue"}>
                {STATES[cycle.state as State] ?? cycle.state}
              </Tag>
              {openMajors > 0 && <Tag pen="red">{openMajors} major open</Tag>}
            </div>
            <h1 className="page-title mt-3">{cycle.organization.name}</h1>
            <p className="mt-2 text-sm text-on-surface-variant">
              {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") ||
                "No standards selected"}
              {cycle.organization.country && ` · ${cycle.organization.country}`}
              {cycle.owner && ` · owned by ${cycle.owner.name}`}
            </p>
          </div>

          <dl className="flex gap-3">
            {(
              [
                ["Certified", cycle.decisionDate],
                ["Expires", cycle.expiryDate],
              ] as const
            ).map(([label, date]) => (
              <div key={label} className="rounded-2xl bg-surface px-5 py-4 shadow-sm">
                <dt className="eyebrow">{label}</dt>
                <dd className="num mt-1.5 text-base font-medium">{fmtDate(date)}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Position on the lifecycle: filled behind, tonal ahead. */}
        {position >= 0 && (
          <div
            className="relative z-10 mt-8 flex gap-1.5"
            aria-label={`Stage ${position + 1} of ${MAIN_PATH.length}`}
          >
            {MAIN_PATH.map((s, i) => (
              <div
                key={s}
                title={STATES[s]}
                className={`h-2 flex-1 rounded-full transition-colors duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${
                  i < position
                    ? "bg-primary/40"
                    : i === position
                      ? "bg-primary"
                      : "bg-surface-container-low"
                }`}
              />
            ))}
          </div>
        )}

        <div className="relative z-10 mt-8 rounded-2xl bg-surface px-6 py-5">
          <TransitionBar cycleId={cycle.id} offers={list} />
        </div>
      </header>

      <CycleTabs id={cycle.id} />

      {children}
    </div>
  );
}
