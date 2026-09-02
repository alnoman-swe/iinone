import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { APPLICATION_KEY } from "@/lib/workflow";
import type { FormSchema } from "@/lib/forms";
import { getIssuer } from "@/lib/settings-server";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { fmtDate, Tag } from "@/components/ui";

export default async function DocumentPage({
  params,
  searchParams,
}: PageProps<"/cycles/[id]/documents/[key]">) {
  const { id, key } = await params;
  const { view } = await searchParams;

  const [cycle, template, actor, issuer] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: { organization: true, forms: { where: { templateKey: key } } },
    }),
    prisma.formTemplate.findUnique({ where: { key } }),
    currentActor(),
    getIssuer(),
  ]);
  if (!cycle || !template) notFound();

  const record = cycle.forms[0];
  const schema: FormSchema = JSON.parse(template.schema);

  // A brand-new application prefills from what the CRM already knows.
  const data = record
    ? JSON.parse(record.data)
    : key === APPLICATION_KEY
      ? {
          legalName: cycle.organization.name,
          country: cycle.organization.country,
          address: cycle.organization.address,
          contactName: cycle.organization.contactName,
          contactEmail: cycle.organization.contactEmail,
          contactPhone: cycle.organization.contactPhone,
          naceCode: cycle.organization.naceCode,
          standards: JSON.parse(cycle.schemes || "[]").map((s: { scheme: string }) => s.scheme),
        }
      : {};

  const isDocument = view === "document";
  const canEdit = !record?.submittedAt && actor.roles.length > 0;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <Link href={`/cycles/${cycle.id}/documents`} className="stamp hover:text-ink">
            ← All documents
          </Link>
          <span className="text-base font-medium">{template.name}</span>
          <span className="stamp">v{template.version}</span>
          {record?.submittedAt && <Tag pen="green">Submitted {fmtDate(record.submittedAt)}</Tag>}
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/cycles/${cycle.id}/documents/${key}`}
            className={`btn ${isDocument ? "btn-quiet" : ""}`}
          >
            Fill in
          </Link>
          <Link
            href={`/cycles/${cycle.id}/documents/${key}?view=document`}
            className={`btn ${isDocument ? "" : "btn-quiet"}`}
          >
            Read as document
          </Link>
          {isDocument && <PrintButton />}
          <Link href={`/forms/${key}`} className="btn btn-quiet">
            Edit template
          </Link>
        </div>
      </div>

      {isDocument ? (
        <DocumentView
          schema={schema}
          data={data}
          issuer={issuer}
          header={{
            title: template.name,
            reference: cycle.reference,
            client: cycle.organization.name,
            meta: record?.submittedAt ? `Submitted ${fmtDate(record.submittedAt)}` : "Draft",
          }}
        />
      ) : (
        <SchemaForm
          cycleId={cycle.id}
          templateKey={key}
          schema={schema}
          initialData={data}
          canEdit={canEdit}
          submittedAt={record?.submittedAt?.toISOString() ?? null}
          submitLabel={key === APPLICATION_KEY ? "Submit application" : "Mark complete"}
        />
      )}
    </div>
  );
}
