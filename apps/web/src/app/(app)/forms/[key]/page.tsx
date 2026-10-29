import { BackLink } from "@/components/ui";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import type { FormSchema } from "@iinone/core/forms";
import { TemplateBuilder } from "@/components/TemplateBuilder";

export const metadata = { title: "Template builder" };

export default async function BuilderPage({ params }: PageProps<"/forms/[key]">) {
  const { key } = await params;
  const { template, inUse } = await api<Data<SettingsAdminService["template"]>>(`/settings/templates/${key}`);

  const schema: FormSchema = JSON.parse(template.schema);

  return (
    <div className="space-y-3">
      <BackLink href="/forms">All templates</BackLink>
      <TemplateBuilder
        templateKey={template.key}
        name={template.name}
        schema={schema}
        inUse={inUse}
      />
    </div>
  );
}
