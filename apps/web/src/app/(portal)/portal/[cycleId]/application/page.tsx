import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";

import { requireClientCycle } from "@/lib/portal-server";
import { APPLICATION_KEY } from "@iinone/core/workflow";
import type { FormSchema } from "@iinone/core/forms";
import { prefillApplication } from "@iinone/core/bridge";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { Tag, fmtDateIn } from "@/components/ui";

export const metadata = { title: "Application" };

export default async function PortalApplicationPage({
  params,
}: PageProps<"/portal/[cycleId]/application">) {
  const { cycleId } = await params;

  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle, actor } = loaded;

  const { template, issuer } = await api<Data<PortalService["template"]>>(`/portal/cycles/${cycleId}/templates/${APPLICATION_KEY}`);

  const record = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  const schema: FormSchema = JSON.parse(template.schema);

  // A blank application starts from what we already hold, so the client is not
  // asked to retype their own name and address.
  const data = record
    ? JSON.parse(record.data)
    : prefillApplication(cycle.organization, cycle.schemes);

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
        {record?.submittedAt && <Tag pen="green">Submitted {fmtDateIn(record.submittedAt, actor.zone)}</Tag>}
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
            meta: `Submitted ${fmtDateIn(record.submittedAt, actor.zone)}`,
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
