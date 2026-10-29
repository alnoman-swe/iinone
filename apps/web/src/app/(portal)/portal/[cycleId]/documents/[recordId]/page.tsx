import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { APPLICATION_KEY } from "@/lib/workflow";
import { AUDIT_TYPES } from "@iinone/core/domain";
import type { FormSchema } from "@/lib/forms";
import { getIssuer } from "@/lib/settings-server";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { BackLink, fmtDate } from "@/components/ui";

export const metadata = { title: "Audit report" };

/** A signed-off audit report, read-only, exactly as it was signed. */
export default async function PortalReport({ params }: PageProps<"/portal/[cycleId]/documents/[recordId]">) {
  const { cycleId, recordId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  // Same rule as the list: submitted, tied to one of this cycle's audits, never the application.
  const record = cycle.forms.find((f) => f.id === recordId && f.submittedAt && f.templateKey !== APPLICATION_KEY);
  const audit = record && cycle.auditEvents.find((a) => a.id === record.scope);
  if (!record || !audit) notFound();

  const [template, issuer] = await Promise.all([
    prisma.formTemplate.findFirst({ where: { key: record.templateKey } }),
    getIssuer(),
  ]);
  if (!template) notFound();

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
          meta: `Submitted ${fmtDate(record.submittedAt)}`,
        }}
        signature={{ by: record.submittedBy, at: record.submittedAt, version: record.templateVersion }}
      />
    </div>
  );
}
