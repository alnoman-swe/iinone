import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import type { FormSchema } from "@iinone/core/forms";
import { createTemplate } from "@/app/actions";
import { Empty, fmtDate, PageHeader, Req, Tag } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { TEMPLATE_CATEGORIES } from "@iinone/core/domain";

export const metadata = { title: "Templates" };

export default async function TemplatesPage() {
  const { templates, used: usedBy } = await api<Data<SettingsAdminService["templates"]>>("/settings/templates");
  const used = new Map(Object.entries(usedBy));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Document templates"
        title="Every form in this system, editable here"
        lead="Questions, sections, answer types and the rules that reveal follow-up questions all live in the template. Change one and every future record follows — no Word file to reissue, no release to wait for."
      />

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Templates</h2>
          <span className="stamp">{templates.length} published</span>
        </div>

        {templates.length === 0 ? (
          <Empty>No templates yet. Create the first one below.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {templates.map((t) => {
              const schema: FormSchema = JSON.parse(t.schema);
              const fields = schema.sections.flatMap((s) => s.fields);
              const conditional = fields.filter((f) => f.visibleWhen).length;

              return (
                <li key={t.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 transition-colors duration-150 hover:bg-cream-200">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5">
                      <Link href={`/forms/${t.key}`} className="text-[0.9375rem] font-semibold hover:underline">
                        {t.name}
                      </Link>
                      <Tag>{TEMPLATE_CATEGORIES[t.category as keyof typeof TEMPLATE_CATEGORIES] ?? t.category}</Tag>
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

        <ActionForm action={createTemplate} className="flex flex-wrap items-end gap-3 border-t border-outline-variant bg-charcoal-25 p-6">
          <div className="min-w-[240px] flex-1">
            <label className="label" htmlFor="name">
              New template name
              <Req />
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
          <Submit busyText="Creating…">Create template</Submit>
        </ActionForm>
      </section>
    </div>
  );
}
