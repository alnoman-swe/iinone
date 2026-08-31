import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { offers } from "@/lib/workflow";
import { MAIN_PATH, SCHEME_NAMES, STATES, type State } from "@/lib/domain";
import { TransitionBar } from "@/components/TransitionBar";
import { Breadcrumb, fmtDate, Tag } from "@/components/ui";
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
      <Breadcrumb
        items={[
          { href: "/register", label: "Register" },
          { label: cycle.organization.name },
        ]}
      />

      <header className="rounded-2xl border border-outline-variant bg-surface-container px-6 py-6 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs tracking-[0.08em] text-on-surface-variant">
                {cycle.reference}
              </span>
              <Tag pen={cycle.state === "CERTIFIED" ? "green" : "blue"}>
                {STATES[cycle.state as State] ?? cycle.state}
              </Tag>
              {openMajors > 0 && <Tag pen="red">{openMajors} major open</Tag>}
            </div>
            <h1 className="page-title mt-2.5">{cycle.organization.name}</h1>
            <p className="mt-2 text-sm text-on-surface-variant">
              {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") ||
                "No standards selected"}
              {cycle.organization.country && ` · ${cycle.organization.country}`}
              {cycle.owner && ` · owned by ${cycle.owner.name}`}
            </p>
          </div>

          <dl className="flex gap-2.5">
            {(
              [
                ["Certified", cycle.decisionDate],
                ["Expires", cycle.expiryDate],
              ] as const
            ).map(([label, date]) => (
              <div key={label} className="rounded-lg border border-outline-variant bg-surface px-4 py-3">
                <dt className="eyebrow">{label}</dt>
                <dd className="num mt-1 text-sm font-semibold">{fmtDate(date)}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Position on the lifecycle: filled behind, tonal ahead. */}
        {position >= 0 && (
          <div
            className="mt-7 flex gap-1"
            aria-label={`Stage ${position + 1} of ${MAIN_PATH.length}`}
          >
            {MAIN_PATH.map((s, i) => (
              <div
                key={s}
                title={STATES[s]}
                className={`h-1.5 flex-1 rounded-xs transition-colors duration-200 ${
                  i < position
                    ? "bg-forest-600"
                    : i === position
                      ? "bg-primary"
                      : "bg-charcoal-200"
                }`}
              />
            ))}
          </div>
        )}

        <div className="mt-6 rounded-xl border border-outline-variant bg-surface px-5 py-4">
          <TransitionBar cycleId={cycle.id} offers={list} />
        </div>
      </header>

      <CycleTabs id={cycle.id} />

      {children}
    </div>
  );
}
