import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { SCHEME_NAMES, STATES, type State } from "@iinone/core/domain";
import { nextDue } from "@/lib/schedule";
import { ClientDetails } from "@/components/ClientForms";
import { InvitePortal } from "@/components/InvitePortal";
import { Callout, Empty, fmtDate, Tag } from "@/components/ui";

export const metadata = { title: "Client" };

/** The client at a glance, and the details themselves, editable in place. */
export default async function ClientOverview({ params }: PageProps<"/clients/[id]">) {
  const { id } = await params;

  const client = await prisma.organization.findUnique({
    where: { id },
    include: {
      cycles: {
        orderBy: { createdAt: "desc" },
        include: {
          owner: { select: { name: true } },
          certificate: true,
          auditEvents: { include: { findings: true } },
        },
      },
      users: { select: { id: true, name: true, email: true, passwordHash: true } },
      appointments: {
        where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: new Date() } },
        orderBy: { start: "asc" },
        take: 3,
        include: { owner: { select: { name: true } } },
      },
    },
  });
  if (!client) notFound();

  const openMajors = client.cycles
    .flatMap((c) => c.auditEvents)
    .flatMap((a) => a.findings)
    .filter((f) => f.type === "MAJOR" && f.status !== "CLOSED");

  const overdue = client.cycles
    .map((c) => {
      const stage2 = c.auditEvents.find((a) => a.type === "STAGE2");
      const completed = c.auditEvents
        .filter((a) => a.type === "SURVEILLANCE" && a.actualEnd)
        .map((a) => a.actualEnd!);
      return { cycle: c, due: nextDue(c.decisionDate, { anchor: stage2?.actualEnd ?? undefined, completed }) };
    })
    .filter((r) => r.due?.status === "OVERDUE");

  return (
    <div className="space-y-6">
      {(openMajors.length > 0 || overdue.length > 0) && (
        <Callout tone="danger" title="This client needs attention">
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {openMajors.length > 0 && (
              <li>
                {openMajors.length} major non-conformity{openMajors.length === 1 ? "" : "ies"} still
                open
              </li>
            )}
            {overdue.map(({ cycle, due }) => (
              <li key={cycle.id}>
                {due!.label} overdue by {Math.abs(due!.daysRemaining)} days on{" "}
                <Link href={`/cycles/${cycle.id}`} className="underline">
                  {cycle.reference}
                </Link>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Client details</h2>
            <span className="stamp">Reaches every document we send them</span>
          </div>
          <ClientDetails client={client} />
        </section>

        <div className="space-y-6">
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Portal access</h2>
              <Link href="/settings/people" className="stamp underline">
                People
              </Link>
            </div>
            {client.users.length === 0 ? (
              <div className="px-6 py-4">
                <p className="text-sm text-muted">
                  Nobody at {client.name} can sign in yet. An invite goes to the contact email and
                  opens this organisation, and nothing else, to them.
                </p>
                <InvitePortal organizationId={client.id} />
              </div>
            ) : (
              <ul className="border-t border-outline-variant">
                {client.users.map((u) => (
                  <li key={u.id} className="flex items-center gap-3 border-b border-outline-variant px-6 py-3.5 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <Link href={`/settings/people/${u.id}`} className="text-sm font-medium hover:underline">
                        {u.name}
                      </Link>
                      <p className="help mt-0.5 truncate">{u.email}</p>
                    </div>
                    <Tag pen={u.passwordHash ? "green" : "amber"}>
                      {u.passwordHash ? "Active" : "Invited"}
                    </Tag>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Certifications</h2>
              <Link href={`/clients/${client.id}/cycles`} className="stamp underline">
                All
              </Link>
            </div>
            {client.cycles.length === 0 ? (
              <Empty>No certification opened yet.</Empty>
            ) : (
              <ul className="border-t border-outline-variant">
                {client.cycles.slice(0, 4).map((c) => {
                  const schemes: { scheme: string }[] = JSON.parse(c.schemes || "[]");
                  return (
                    <li key={c.id} className="border-b border-outline-variant px-6 py-3.5 last:border-b-0">
                      <Link href={`/cycles/${c.id}`} className="num text-xs text-primary hover:underline">
                        {c.reference}
                      </Link>
                      <div className="mt-1 flex items-center justify-between gap-3">
                        <span className="text-sm">
                          {schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme).join(" + ") || "—"}
                        </span>
                        <Tag pen={c.state === "CERTIFIED" ? "green" : "blue"}>
                          {STATES[c.state as State] ?? c.state}
                        </Tag>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Coming up</h2>
              <Link href={`/clients/${client.id}/appointments`} className="stamp underline">
                Diary
              </Link>
            </div>
            {client.appointments.length === 0 ? (
              <Empty>Nothing booked with this client.</Empty>
            ) : (
              <ul className="border-t border-outline-variant">
                {client.appointments.map((a) => (
                  <li key={a.id} className="border-b border-outline-variant px-6 py-3.5 last:border-b-0">
                    <div className="text-sm font-medium">{a.title}</div>
                    <div className="stamp mt-0.5">
                      {fmtDate(a.start)}
                      {a.owner && ` · ${a.owner.name}`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
