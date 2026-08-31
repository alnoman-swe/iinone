import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import type { AuditInput } from "@/lib/manday/types";
import type { FeeInput } from "@/lib/manday/fees";
import { AprWorkbench } from "@/components/AprWorkbench";
import { ApproveApr } from "@/components/ApproveApr";
import { fmtDate, Tag } from "@/components/ui";

const DEFAULT_FEES: FeeInput = {
  currency: "USD",
  dayRate: 550,
  travelDaysPerVisit: 1,
  travelDayRate: 275,
  expensesPerVisit: 400,
  annualFee: 350,
  applicationFee: 300,
  certificateFee: 250,
  annualIncreasePercent: 4,
};

export default async function AprPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, actor] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        organization: { include: { sites: true } },
        aprs: { include: { approvedBy: true }, orderBy: { version: "desc" } },
      },
    }),
    currentActor(),
  ]);
  if (!cycle) notFound();

  const latest = cycle.aprs[0];
  const sites = cycle.organization.sites.map((s) => ({
    id: s.id,
    name: s.name,
    employees: s.employees,
    isHeadOffice: s.isHeadOffice,
    temporary: s.temporary,
  }));

  const input: AuditInput = latest
    ? { ...JSON.parse(latest.input), sites }
    : {
        schemes: JSON.parse(cycle.schemes || "[]"),
        sites,
        shifts: { count: 1, identical: true },
        adjustments: [],
        integrated: false,
        integrationPercent: 20,
      };

  const canEdit =
    actor.roles.includes("SCHEME_MANAGER") || actor.roles.includes("APP_REVIEWER");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Every figure below is derived, not typed. Change an input and the trace on the right
          rebuilds itself, each step stamped with the clause that produced it.
        </p>
        {latest && (
          <div className="flex items-center gap-2">
            <Tag pen={latest.status === "APPROVED" ? "green" : "muted"}>
              v{latest.version} {latest.status}
            </Tag>
            {latest.approvedBy && (
              <span className="stamp">
                {latest.approvedBy.name} · {fmtDate(latest.approvedAt)}
              </span>
            )}
            {latest.status === "DRAFT" && <ApproveApr aprId={latest.id} />}
          </div>
        )}
      </div>

      <AprWorkbench
        cycleId={cycle.id}
        sites={sites}
        initialInput={input}
        initialFees={latest ? JSON.parse(latest.feeInput) : DEFAULT_FEES}
        status={latest?.status ?? "NOT STARTED"}
        canEdit={canEdit}
      />

      {cycle.aprs.length > 1 && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Version history</h2>
            <span className="stamp">Approved versions are frozen</span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>Version</th>
                <th>Status</th>
                <th className="text-right">Mandays</th>
                <th>Approved by</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {cycle.aprs.map((a) => (
                <tr key={a.id}>
                  <td>v{a.version}</td>
                  <td>
                    <Tag pen={a.status === "APPROVED" ? "green" : "muted"}>{a.status}</Tag>
                  </td>
                  <td className="text-right">{JSON.parse(a.derivation).initial.toFixed(1)}</td>
                  <td className="font-sans">{a.approvedBy?.name ?? "—"}</td>
                  <td>{fmtDate(a.approvedAt ?? a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
