import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { completeness, type FormSchema } from "@/lib/forms";
import { startForm } from "@/app/actions";
import { fmtDate, Tag } from "@/components/ui";

export default async function DocumentsPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, templates] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: { forms: true },
    }),
    prisma.formTemplate.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
  ]);
  if (!cycle) notFound();

  const byKey = new Map(cycle.forms.map((f) => [f.templateKey, f]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Every document on this cycle is a template filled in here. Change what a document asks for
          in the <Link href="/forms" className="underline">template builder</Link> and every future
          record follows, with no code change and no Word file to pass around.
        </p>
        <Link href="/forms" className="btn btn-quiet">
          Manage templates
        </Link>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Documents</h2>
          <span className="stamp">
            {cycle.forms.length} of {templates.length} started
          </span>
        </div>

        <ul className="divide-y divide-outline-variant/60">
          {templates.map((t) => {
            const record = byKey.get(t.key);
            const schema: FormSchema = JSON.parse(t.schema);
            const percent = record ? completeness(schema, JSON.parse(record.data)) : 0;

            return (
              <li key={t.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-7 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-base font-medium">{t.name}</span>
                    <span className="stamp">v{t.version}</span>
                    {record?.submittedAt && <Tag pen="green">Submitted</Tag>}
                    {record && !record.submittedAt && <Tag pen="amber">In progress</Tag>}
                  </div>
                  {t.intro && <p className="mt-0.5 text-sm text-muted">{t.intro}</p>}
                  {record && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1 w-32 bg-ground">
                        <div className="h-full bg-pen-blue" style={{ width: `${percent}%` }} />
                      </div>
                      <span className="num text-xs text-muted">{percent}%</span>
                      <span className="stamp">
                        {record.submittedAt
                          ? `Submitted ${fmtDate(record.submittedAt)}`
                          : `Updated ${fmtDate(record.updatedAt)}`}
                      </span>
                    </div>
                  )}
                </div>

                {record ? (
                  <div className="flex gap-2">
                    <Link href={`/cycles/${cycle.id}/documents/${t.key}`} className="btn btn-quiet">
                      Edit
                    </Link>
                    <Link
                      href={`/cycles/${cycle.id}/documents/${t.key}?view=document`}
                      className="btn btn-quiet"
                    >
                      Read as document
                    </Link>
                  </div>
                ) : (
                  <form action={startForm.bind(null, cycle.id, t.key)}>
                    <button className="btn" type="submit">
                      Start
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
