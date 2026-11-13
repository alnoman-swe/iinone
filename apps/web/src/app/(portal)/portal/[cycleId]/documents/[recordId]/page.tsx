import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";

import { requireClientCycle } from "@/lib/portal-server";
import { APPLICATION_KEY } from "@iinone/core/workflow";
import { AUDIT_TYPES } from "@iinone/core/domain";
import type { FormSchema } from "@iinone/core/forms";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { BackLink, fmtDateIn } from "@/components/ui";

export const metadata = { title: "Audit report" };

/** A signed-off audit report, read-only, exactly as it was signed. */
export default async function PortalReport({ params }: PageProps<"/portal/[cycleId]/documents/[recordId]">) {
  const { cycleId, recordId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle, actor } = loaded;

  // Same rule as the list: submitted, tied to one of this cycle's audits, never the application.
  const record = cycle.forms.find((f) => f.id === recordId && f.submittedAt && f.templateKey !== APPLICATION_KEY);
  const audit = record && cycle.auditEvents.find((a) => a.id === record.scope);
  if (!record || !audit) notFound();

  const { template, issuer } = await api<Data<PortalService["template"]>>(`/portal/cycles/${cycleId}/templates/${record.templateKey}`);

  const schema: FormSchema = JSON.parse(record.schemaSnapshot || template.schema);
  const visit = AUDIT_TYPES[audit.type as keyof typeof AUDIT_TYPES] ?? audit.type;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <BackLink href={`/portal/${cycle.id}/documents`}>All documents</BackLink>
        <PrintButton />
      </div>
      <DocumentView
        schema={schema}
        data={JSON.parse(record.data)}
        issuer={issuer}
        header={{
          title: `${template.name} — ${visit}`,
          reference: cycle.reference,
          client: cycle.organization.name,
          meta: `Submitted ${fmtDateIn(record.submittedAt, actor.zone)}`,
        }}
        signature={{ by: record.submittedBy, at: record.submittedAt, version: record.templateVersion, zone: actor.zone }}
      />
    </div>
  );
}
