import Link from "next/link";
import { prisma } from "@/lib/db";
import type { FormSchema } from "@/lib/forms";
import { createTemplate } from "@/app/actions";
import { Empty, fmtDate, Tag } from "@/components/ui";

export default async function TemplatesPage() {
  const [templates, counts] = await Promise.all([
    prisma.formTemplate.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
    prisma.formRecord.groupBy({ by: ["templateKey"], _count: { _all: true } }),
  ]);
  const used = new Map(counts.map((c) => [c.templateKey, c._count._all]));

  return (
    <div className="space-y-8">
      <header>
        <p className="eyebrow">Document templates</p>
        <h1 className="page-title mt-2">
          Every form in this system, editable here
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Questions, sections, answer types and the rules that reveal follow-up questions all live in
          the template. Change one and every future record follows — no Word file to reissue, no
          release to wait for.
        </p>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Templates</h2>
          <span className="stamp">{templates.length} published</span>
        </div>

        {templates.length === 0 ? (
          <Empty>No templates yet. Create the first one below.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant/60">
            {templates.map((t) => {
              const schema: FormSchema = JSON.parse(t.schema);
              const fields = schema.sections.flatMap((s) => s.fields);
              const conditional = fields.filter((f) => f.visibleWhen).length;

              return (
                <li key={t.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-7 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5">
                      <Link href={`/forms/${t.key}`} className="text-base font-medium hover:underline">
                        {t.name}
                      </Link>
                      <Tag>{t.category}</Tag>
                      <span className="stamp">v{t.version}</span>
                    </div>
                    {t.intro && <p className="mt-0.5 text-sm text-muted">{t.intro}</p>}
                    <div className="stamp mt-1">
                      {schema.sections.length} sections · {fields.length} questions ·{" "}
                      {conditional} conditional · used by {used.get(t.key) ?? 0} record(s) · updated{" "}
                      {fmtDate(t.updatedAt)}
                    </div>
                  </div>
                  <Link href={`/forms/${t.key}`} className="btn btn-quiet">
                    Open builder
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        <form action={createTemplate} className="flex flex-wrap items-end gap-3 bg-ground p-7">
          <div className="min-w-[240px] flex-1">
            <label className="label" htmlFor="name">
              New template name
            </label>
            <input
              id="name"
              name="name"
              className="input"
              placeholder="e.g. Surveillance Audit Report"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="category">
              Used by
            </label>
            <select id="category" name="category" className="input w-40">
              <option value="SALES">Sales</option>
              <option value="AUDIT">Audit</option>
              <option value="REVIEW">Review</option>
              <option value="GENERAL">General</option>
            </select>
          </div>
          <button className="btn" type="submit">
            Create template
          </button>
        </form>
      </section>
    </div>
  );
}
