import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import type { FormSchema } from "@/lib/forms";
import { TemplateBuilder } from "@/components/TemplateBuilder";

export const metadata = { title: "Template builder" };

export default async function BuilderPage({ params }: PageProps<"/forms/[key]">) {
  const { key } = await params;
  const [template, inUse] = await Promise.all([
    prisma.formTemplate.findUnique({ where: { key } }),
    prisma.formRecord.count({ where: { templateKey: key } }),
  ]);
  if (!template) notFound();

  const schema: FormSchema = JSON.parse(template.schema);

  return (
    <div className="space-y-3">
      <Link href="/forms" className="stamp no-print hover:text-ink">
        ← All templates
      </Link>
      <TemplateBuilder
        templateKey={template.key}
        name={template.name}
        schema={schema}
        inUse={inUse}
      />
    </div>
  );
}
