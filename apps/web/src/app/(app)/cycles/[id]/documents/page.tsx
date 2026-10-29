import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { completeness, type FormSchema } from "@/lib/forms";
import { isPerVisit } from "@/lib/bridge";
import { AUDIT_STATUSES, AUDIT_TYPES } from "@iinone/core/domain";
import { startForm } from "@/app/actions";
import { Empty, fmtDate, fmtSize, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Documents" };

type Template = { key: string; name: string; version: string; intro: string; schema: string };
type Record_ = {
  templateKey: string;
  scope: string;
  data: string;
  submittedAt: Date | null;
  submittedBy: string;
  updatedAt: Date;
};

/**
 * One row per document: what it is, how far it has got, who signed it, and
 * the two ways in. Shared by the cycle-level list and the per-visit lists so
 * an audit report reads exactly like an application.
 */
function DocumentRow({
  cycleId,
  template: t,
  record,
  scope,
}: {
  cycleId: string;
  template: Template;
  record?: Record_;
  scope: string;
}) {
  const schema: FormSchema = JSON.parse(t.schema);
  const percent = record ? completeness(schema, JSON.parse(record.data)) : 0;
  const query = scope ? `?visit=${scope}` : "";
  const href = `/cycles/${cycleId}/documents/${t.key}${query}`;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <span className="text-base font-medium">{t.name}</span>
          <span className="stamp">v{t.version}</span>
          {record?.submittedAt && <Tag pen="green">Submitted</Tag>}
          {record && !record.submittedAt && <Tag pen="amber">In progress</Tag>}
          {!record && <Tag>Not started</Tag>}
        </div>
        {t.intro && !record && <p className="mt-0.5 text-sm text-muted">{t.intro}</p>}
        {record && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <div className="h-1 w-32 bg-ground">
              <div
                className={`h-full ${record.submittedAt ? "bg-pen-green" : "bg-pen-blue"}`}
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="num text-xs text-muted">{percent}%</span>
            <span className="stamp">
              {record.submittedAt
                ? `Submitted ${fmtDate(record.submittedAt)}${record.submittedBy ? ` by ${record.submittedBy}` : ""}`
                : `Updated ${fmtDate(record.updatedAt)}`}
            </span>
          </div>
        )}
      </div>

      {record ? (
        <div className="flex gap-2">
          <Link href={href} className="btn btn-quiet">
            {record.submittedAt ? "Open" : "Continue"}
          </Link>
          <Link href={`${href}${query ? "&" : "?"}view=document`} className="btn btn-quiet">
            Read as document
          </Link>
        </div>
      ) : (
        <form action={startForm.bind(null, cycleId, t.key, scope)}>
          <button className="btn" type="submit">
            Start
          </button>
        </form>
      )}
    </li>
  );
}

export default async function DocumentsPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, templates] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        forms: true,
        auditEvents: { orderBy: { createdAt: "asc" }, include: { findings: { select: { id: true, reference: true } } } },
        files: {
          select: { id: true, name: true, size: true, category: true, findingId: true, note: true, uploadedByName: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        },
      },
    }),
    prisma.formTemplate.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
  ]);
  if (!cycle) notFound();

  const cycleTemplates = templates.filter((t) => !isPerVisit(t.category));
  const visitTemplates = templates.filter((t) => isPerVisit(t.category));
  const record = (key: string, scope: string) =>
    cycle.forms.find((f) => f.templateKey === key && f.scope === scope);

  const submitted = cycle.forms.filter((f) => f.submittedAt).length;
  const refOf = new Map(cycle.auditEvents.flatMap((e) => e.findings).map((f) => [f.id, f.reference]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Every document on this cycle is a template filled in here. A submitted document is frozen
          under the template wording in force when it was signed; change what a document asks for in
          the <Link href="/forms" className="underline">template builder</Link> and every future
          record follows.
        </p>
        <Link href="/forms" className="btn btn-quiet">
          Manage templates
        </Link>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Cycle documents</h2>
          <span className="stamp">
            {submitted} submitted · {cycle.forms.length} started
          </span>
        </div>
        {cycleTemplates.length === 0 ? (
          <Empty>No cycle-level templates are published.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cycleTemplates.map((t) => (
              <DocumentRow key={t.key} cycleId={cycle.id} template={t} record={record(t.key, "")} scope="" />
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Audit documents</h2>
          <span className="stamp">One per visit · ISO 17021-1 §9.4.8</span>
        </div>
        {visitTemplates.length === 0 ? (
          <Empty>No audit templates are published. Create one in the builder under “Audit”.</Empty>
        ) : cycle.auditEvents.length === 0 ? (
          <Empty>
            Nothing yet. Audit reports appear here for each visit once it is planned on the Audits
            tab.
          </Empty>
        ) : (
          cycle.auditEvents.map((event) => (
            <div key={event.id} className="border-t border-outline-variant first:border-t-0">
              <div className="flex flex-wrap items-baseline gap-3 bg-ground px-6 py-2">
                <span className="text-sm font-medium">
                  {AUDIT_TYPES[event.type as keyof typeof AUDIT_TYPES] ?? event.type}
                </span>
                <Tag pen={STATUS_PEN[event.status] ?? "muted"}>
                  {AUDIT_STATUSES[event.status as keyof typeof AUDIT_STATUSES] ?? event.status}
                </Tag>
                <span className="stamp">
                  {fmtDate(event.actualStart ?? event.plannedStart)} · {event.mandays} mandays
                </span>
                <Link href={`/cycles/${cycle.id}/audits`} className="stamp ml-auto hover:text-ink">
                  Open visit →
                </Link>
              </div>
              <ul className="divide-y divide-outline-variant">
                {visitTemplates.map((t) => (
                  <DocumentRow
                    key={t.key}
                    cycleId={cycle.id}
                    template={t}
                    record={record(t.key, event.id)}
                    scope={event.id}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">From the client</h2>
          <span className="stamp">Uploaded through the client portal</span>
        </div>
        {cycle.files.length === 0 ? (
          <Empty>Nothing uploaded yet. Stage 1 documentation and finding evidence land here.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cycle.files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-6 py-3.5">
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="stamp">
                    {f.findingId
                      ? `Evidence for ${refOf.get(f.findingId) ?? "a finding"}`
                      : f.category === "MS_DOCS"
                        ? "Management system documentation"
                        : "Other"}
                    {" · "}
                    {fmtSize(f.size)} ·{" "}
                    {f.uploadedByName} · {fmtDate(f.createdAt)}
                  </span>
                  {f.note && <p className="mt-0.5 text-xs">{f.note}</p>}
                </div>
                <a href={`/api/files/${f.id}`} className="btn btn-quiet btn-sm">
                  Download
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
