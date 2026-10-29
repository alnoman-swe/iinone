import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import type { AuditInput, Site } from "@iinone/core/manday/types";
import { APPLICATION_KEY } from "@/lib/workflow";
import { AprWorkbench } from "@/components/AprWorkbench";
import { ApproveApr } from "@/components/ApproveApr";
import { PrintButton } from "@/components/PrintButton";
import { Callout, fmtDate, Tag } from "@/components/ui";
import { currentTables, feeBookOf, getBody } from "@/lib/settings-server";
import { APR_STATUSES } from "@iinone/core/domain";

export const metadata = { title: "Audit programme" };

/** Which sites, at what size, an APR was computed from — for the staleness check. */
const siteKey = (sites: Site[]) =>
  [...sites]
    .map((s) => `${s.id}:${s.employees}:${s.isHeadOffice ? 1 : 0}:${s.temporary ? 1 : 0}`)
    .sort()
    .join("|");

export default async function AprPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, actor, body, tables] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        organization: { include: { sites: true } },
        aprs: { include: { approvedBy: true }, orderBy: { version: "desc" } },
        forms: { where: { templateKey: APPLICATION_KEY, scope: "" } },
      },
    }),
    currentActor(),
    getBody(),
    currentTables(),
  ]);
  if (!cycle) notFound();

  const latest = cycle.aprs[0];
  const approved = cycle.aprs.find((a) => a.status === "APPROVED");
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

  // The approved figures were computed from the sites as they then stood. If
  // the estate has moved since, the frozen programme no longer describes it.
  const approvedInput: AuditInput | null = approved ? JSON.parse(approved.input) : null;
  const stale = approvedInput !== null && siteKey(approvedInput.sites) !== siteKey(sites);

  const application = cycle.forms[0];

  const canEdit =
    actor.roles.includes("SCHEME_MANAGER") || actor.roles.includes("APP_REVIEWER");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm leading-relaxed text-muted">
          <span className="font-medium text-ink">Step 2 of the cycle.</span> Set the standards, sites
          and factors on the left; the audit days, the three-year visit plan and the fee schedule on
          the right are derived from them, never typed, each step stamped with the IAF clause behind
          it. Approve it and the proposal is built from these figures.
        </p>
        <PrintButton label="Print derivation" />
      </div>

      {stale && (
        <Callout tone="warn" title={`Sites have changed since v${approved!.version} was approved`}>
          The approved programme was computed from a different estate. Save a new version so the
          duration and the sample reflect the sites as they are now.
        </Callout>
      )}
      {!application && (
        <Callout tone="info">
          No application has been started on this cycle, so nothing can be suggested from it. The
          programme can still be built by hand.{" "}
          <Link href={`/cycles/${cycle.id}/documents`} className="underline">
            Documents
          </Link>
        </Callout>
      )}
      {application && !application.submittedAt && (
        <Callout tone="info">
          The application is still a draft; suggestions below come from its current answers.
        </Callout>
      )}

      <AprWorkbench
        cycleId={cycle.id}
        sites={sites}
        initialInput={input}
        initialFees={latest ? JSON.parse(latest.feeInput) : feeBookOf(body)}
        tables={tables}
        status={latest?.status ?? "NOT STARTED"}
        canEdit={canEdit}
        actorName={actor.name}
        application={application ? JSON.parse(application.data) : null}
        actions={
          latest && (
            <>
              <span className="stamp">
                v{latest.version}
                {latest.approvedBy && ` · ${latest.approvedBy.name} · ${fmtDate(latest.approvedAt)}`}
              </span>
              {latest.status === "DRAFT" && <ApproveApr aprId={latest.id} />}
            </>
          )
        }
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
                <th scope="col">Version</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right">Mandays</th>
                <th scope="col">Approved by</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {cycle.aprs.map((a) => (
                <tr key={a.id}>
                  <td>v{a.version}</td>
                  <td>
                    <Tag pen={a.status === "APPROVED" ? "green" : "muted"}>{APR_STATUSES[a.status as keyof typeof APR_STATUSES] ?? a.status}</Tag>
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
