import Link from "next/link";
import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { currentActor } from "@/lib/session";
import { APPLICATION_KEY, AUDIT_PLAN_KEY } from "@iinone/core/workflow";
import type { FormSchema } from "@iinone/core/forms";
import { isPerVisit, prefillApplication, prefillAuditPlan, prefillAuditReport } from "@iinone/core/bridge";
import { AUDIT_TYPES, SCHEME_NAMES } from "@iinone/core/domain";
import { SchemaForm } from "@/components/SchemaForm";
import { DocumentView } from "@/components/DocumentView";
import { PrintButton } from "@/components/PrintButton";
import { BackLink, Callout, Tag, fmtDateIn } from "@/components/ui";
import { todayIn } from "@iinone/core/timezone";

export const metadata = { title: "Document" };

export default async function DocumentPage({
  params,
  searchParams,
}: PageProps<"/cycles/[id]/documents/[key]">) {
  const { id, key } = await params;
  const { view, visit } = await searchParams;
  const scope = typeof visit === "string" ? visit : "";

  const [{ cycle, template, issuer }, actor] = await Promise.all([
    api<Data<CyclesService["document"]>>(`/cycles/${id}/documents/${key}?scope=${encodeURIComponent(scope)}`),
    currentActor(),
  ]);

  const perVisit = isPerVisit(template.category);
  const event = scope ? cycle.auditEvents[0] : undefined;
  // A per-visit template opened without a visit, or a cycle template opened
  // with one, is a mistaken link rather than a document.
  if (perVisit !== Boolean(scope) || (scope && !event)) notFound();

  const record = cycle.forms[0];

  // A submitted record renders from the wording it was signed under.
  const schema: FormSchema = JSON.parse(
    record?.submittedAt && record.schemaSnapshot ? record.schemaSnapshot : template.schema,
  );
  const behind = record?.submittedAt && record.templateVersion !== template.version;

  const schemeNames = (JSON.parse(cycle.schemes || "[]") as { scheme: string }[]).map(
    (s) => SCHEME_NAMES[s.scheme] ?? s.scheme,
  );

  // A brand-new record starts from what the CRM already knows.
  const data = record
    ? JSON.parse(record.data)
    : key === APPLICATION_KEY
      ? prefillApplication(cycle.organization, cycle.schemes)
      : event && key === AUDIT_PLAN_KEY
        ? prefillAuditPlan(event, schemeNames, cycle.organization.sites, cycle.scopeStatement)
        : event
          ? prefillAuditReport(event, schemeNames, cycle.organization.sites, todayIn(actor.bodyZone))
          : {};

  const isDocument = view === "document";
  const canEdit = !record?.submittedAt && actor.roles.length > 0;
  const visitLabel = event ? (AUDIT_TYPES[event.type as keyof typeof AUDIT_TYPES] ?? event.type) : "";
  const back = `/cycles/${cycle.id}/documents`;
  const here = `/cycles/${cycle.id}/documents/${key}${scope ? `?visit=${scope}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <BackLink href={back}>All documents</BackLink>
          <span className="text-base font-medium">{template.name}</span>
          {visitLabel && <Tag pen="blue">{visitLabel}</Tag>}
          <span className="stamp">v{record?.submittedAt ? record.templateVersion : template.version}</span>
          {record?.submittedAt && (
            <Tag pen="green">
              Submitted {fmtDateIn(record.submittedAt, actor.zone)}
              {record.submittedBy ? ` · ${record.submittedBy}` : ""}
            </Tag>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href={here} className={`btn ${isDocument ? "btn-quiet" : ""}`}>
            {record?.submittedAt ? "Answers" : "Fill in"}
          </Link>
          <Link href={`${here}${scope ? "&" : "?"}view=document`} className={`btn ${isDocument ? "" : "btn-quiet"}`}>
            Read as document
          </Link>
          {isDocument && <PrintButton />}
          <Link href={`/forms/${key}`} className="btn btn-quiet">
            Edit template
          </Link>
        </div>
      </div>

      {!record && event && key === AUDIT_PLAN_KEY && (
        <Callout tone="info">
          Started from the {visitLabel} visit: the four objectives ISO 17021-1 §9.2.1 requires, the
          scope, criteria, logged audit days and team are filled in. Complete the timetable, then
          submit: the plan goes to the client to agree in their portal, and the team is fixed until
          it is reopened.
        </Callout>
      )}
      {!record && event && key !== AUDIT_PLAN_KEY && (
        <Callout tone="info">
          Started from the {visitLabel} visit: dates, sites sampled and the audit team are filled
          in. Check them before you write.
        </Callout>
      )}
      {behind && (
        <Callout tone="info">
          This record was completed under template v{record.templateVersion}; the template is now
          v{template.version}. It renders as it was signed. Reopen it for editing to bring it onto
          the current wording.
        </Callout>
      )}

      {isDocument ? (
        <DocumentView
          schema={schema}
          data={data}
          issuer={issuer}
          header={{
            title: visitLabel ? `${template.name} — ${visitLabel}` : template.name,
            reference: cycle.reference,
            client: cycle.organization.name,
            meta: record?.submittedAt ? `Submitted ${fmtDateIn(record.submittedAt, actor.zone)}` : "Draft",
          }}
          signature={{
            by: record?.submittedBy ?? "",
            at: record?.submittedAt ?? null,
            version: record?.submittedAt ? record.templateVersion : template.version,
            zone: actor.zone,
          }}
        />
      ) : (
        <SchemaForm
          cycleId={cycle.id}
          templateKey={key}
          scope={scope}
          schema={schema}
          initialData={data}
          canEdit={canEdit}
          submittedAt={record?.submittedAt ? fmtDateIn(record.submittedAt, actor.zone) : null}
          submitLabel={key === APPLICATION_KEY ? "Submit application" : key === AUDIT_PLAN_KEY ? "Submit and send to client" : "Submit"}
        />
      )}
    </div>
  );
}
