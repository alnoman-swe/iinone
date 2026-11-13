import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";

import { requireClientCycle } from "@/lib/portal-server";
import { AUDIT_TYPES } from "@iinone/core/domain";
import { Callout, Empty } from "@/components/ui";
import { FindingResponse } from "@/components/PortalForms";
import { todayIn } from "@iinone/core/timezone";

export const metadata = { title: "Findings" };

export default async function PortalFindings({ params }: PageProps<"/portal/[cycleId]/findings"> ) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const today = todayIn(loaded.actor.bodyZone);

  const groups = loaded.cycle.auditEvents
    .map((a) => ({ audit: a, findings: a.findings }))
    .filter((g) => g.findings.length > 0);

  const open = groups.flatMap((g) => g.findings).filter((f) => f.status === "OPEN").length;
  const files = (await api<Data<PortalService["files"]>>(`/portal/cycles/${cycleId}/files`))
    .filter((f) => f.findingId)
    .reverse();

  return (
    <div className="space-y-6">
      {open > 0 && (
        <Callout tone="warn">
          {open} finding{open === 1 ? "" : "s"} need{open === 1 ? "s" : ""} your response. Tell us
          what you corrected, why it happened, and what stops it happening again. Your auditor
          verifies the evidence before a finding is closed.
        </Callout>
      )}

      {groups.length === 0 ? (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Findings</h2>
          </div>
          <Empty>No findings have been raised against your management system.</Empty>
        </section>
      ) : (
        groups.map(({ audit, findings }) => (
          <section key={audit.id} className="panel">
            <div className="panel-head">
              <h2 className="panel-title">
                {AUDIT_TYPES[audit.type as keyof typeof AUDIT_TYPES] ?? audit.type}
              </h2>
              <span className="stamp">
                {findings.filter((f) => f.status === "OPEN").length} of {findings.length} open
              </span>
            </div>
            <ul className="divide-y divide-outline-variant">
              {findings.map((f) => (
                <FindingResponse
                  key={f.id}
                  finding={{
                    id: f.id,
                    reference: f.reference,
                    clause: f.clause,
                    type: f.type,
                    status: f.status,
                    description: f.description,
                    correction: f.correction,
                    rootCause: f.rootCause,
                    correctiveAction: f.correctiveAction,
                    dueDate: f.dueDate?.toISOString() ?? null,
                    overdue: Boolean(f.dueDate && f.status !== "CLOSED" && f.dueDate < today),
                  }}
                  evidence={files.filter((x) => x.findingId === f.id)}
                  uploadHref={`/portal/${cycleId}/documents?finding=${f.id}#upload`}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
