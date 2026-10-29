import { BackLink } from "@/components/ui";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import type { FormSchema } from "@/lib/forms";
import { TemplateBuilder } from "@/components/TemplateBuilder";

export const metadata = { title: "Template builder" };

export default async function BuilderPage({ params }: PageProps<"/forms/[key]">) {
  const { key } = await params;
  const [template, inUse] = await Promise.all([
    prisma.formTemplate.findFirst({ where: { key } }),
    prisma.formRecord.count({ where: { templateKey: key } }),
  ]);
  if (!template) notFound();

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
