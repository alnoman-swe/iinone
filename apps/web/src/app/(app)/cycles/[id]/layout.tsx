import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { currentActor } from "@/lib/session";
import { offers, reachedAt } from "@iinone/core/workflow";
import { ROLES, SCHEME_NAMES, STATES, type State } from "@iinone/core/domain";
import { TransitionBar } from "@/components/TransitionBar";
import { Stepper } from "@/components/Journey";
import { Breadcrumb, fmtDate, Tag } from "@/components/ui";
import { CycleTabs } from "@/components/CycleTabs";

export default async function CycleLayout({ children, params }: LayoutProps<"/cycles/[id]">) {
  const { id } = await params;

  const [cycle, actor] = await Promise.all([api<Data<CyclesService["header"]>>(`/cycles/${id}/header`), currentActor()]);

  const list = offers({ cycle, actor }).map((o) => ({
    to: o.transition.to,
    action: o.transition.action,
    blockedBy: o.blockedBy,
    where: o.where,
    destructive: o.transition.destructive,
  }));

  const { waitingOn } = cycle;
  const onClient = waitingOn.roles.includes("CLIENT");

  const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");
  const reached = reachedAt(cycle.auditLogs);
  const openMajors = cycle.auditEvents
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED").length;

  return (
    <div className="space-y-6">
      <Breadcrumb
        items={[
          { href: "/register", label: "Register" },
          { href: `/clients/${cycle.organization.id}`, label: cycle.organization.name },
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

        {/* Position on the lifecycle: every stage named, dated where reached. */}
        <div className="mt-7">
          <Stepper state={cycle.state} reached={reached} zone={actor.zone} />
        </div>

        <div className="mt-6 rounded-xl border border-outline-variant bg-surface px-5 py-4">
          {waitingOn.roles.length > 0 && (
            <p className="mb-3 text-xs text-muted">
              Waiting on{" "}
              <span className="font-semibold text-ink">{waitingOn.roles.map((r) => ROLES[r]).join(" or ")}</span>
              {onClient ? null : waitingOn.people.length > 0 ? (
                <> · {waitingOn.people.join(", ")}</>
              ) : (
                <span className="font-semibold text-error">
                  {" "}
                  · nobody free to act holds this role. Add one in Settings › People.
                </span>
              )}
            </p>
          )}
          <TransitionBar cycleId={cycle.id} offers={list} />
        </div>
      </header>

      <CycleTabs id={cycle.id} />

      {children}
    </div>
  );
}
