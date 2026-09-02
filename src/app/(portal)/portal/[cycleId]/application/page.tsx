import { notFound } from "next/navigation";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { APPLICATION_KEY } from "@/lib/workflow";
import type { FormSchema } from "@/lib/forms";
import { getIssuer } from "@/lib/settings-server";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { fmtDate, Tag } from "@/components/ui";

export default async function PortalApplicationPage({
  params,
}: PageProps<"/portal/[cycleId]/application">) {
  const { cycleId } = await params;

  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const [template, issuer] = await Promise.all([
    prisma.formTemplate.findUnique({ where: { key: APPLICATION_KEY } }),
    getIssuer(),
  ]);
  if (!template) notFound();

  const record = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  const schema: FormSchema = JSON.parse(template.schema);

  // A blank application starts from what we already hold, so the client is not
  // asked to retype their own name and address.
  const data = record
    ? JSON.parse(record.data)
    : {
        legalName: cycle.organization.name,
        country: cycle.organization.country,
        address: cycle.organization.address,
        contactName: cycle.organization.contactName,
        contactEmail: cycle.organization.contactEmail,
        contactPhone: cycle.organization.contactPhone,
        naceCode: cycle.organization.naceCode,
        standards: (JSON.parse(cycle.schemes || "[]") as { scheme: string }[]).map((s) => s.scheme),
      };

  // Editable only while the cycle is actually open for an application. This
  // mirrors requireFormAccess, which refuses the write regardless of the UI.
  const canEdit = !record?.submittedAt && cycle.state === "APPLICATION";

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {record?.submittedAt
            ? "Your application is with our review team. This is what you sent."
            : "Tell us about your organisation so we can size and plan your audit."}
        </p>
        {record?.submittedAt && <Tag pen="green">Submitted {fmtDate(record.submittedAt)}</Tag>}
      </div>

      {record?.submittedAt ? (
        <DocumentView
          schema={schema}
          data={data}
          issuer={issuer}
          header={{
            title: template.name,
            reference: cycle.reference,
            client: cycle.organization.name,
            meta: `Submitted ${fmtDate(record.submittedAt)}`,
          }}
        />
      ) : (
        <SchemaForm
          cycleId={cycle.id}
          templateKey={APPLICATION_KEY}
          schema={schema}
          initialData={data}
          canEdit={canEdit}
          submittedAt={null}
          submitLabel="Submit application"
        />
      )}
    </div>
  );
}
