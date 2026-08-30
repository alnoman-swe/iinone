import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { APPLICATION_FORM } from "@/lib/forms";
import { SchemaForm } from "@/components/SchemaForm";

export default async function ApplicationPage({ params }: PageProps<"/cycles/[id]"> ) {
  const { id } = await params;
  const [cycle, actor] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: { application: true, organization: true },
    }),
    currentActor(),
  ]);
  if (!cycle) notFound();

  const data = cycle.application ? JSON.parse(cycle.application.data) : {
    legalName: cycle.organization.name,
    country: cycle.organization.country,
    address: cycle.organization.address,
    contactName: cycle.organization.contactName,
    contactEmail: cycle.organization.contactEmail,
    contactPhone: cycle.organization.contactPhone,
    naceCode: cycle.organization.naceCode,
    standards: JSON.parse(cycle.schemes || "[]").map((s: { scheme: string }) => s.scheme),
  };

  const canEdit =
    !cycle.application?.submittedAt &&
    (actor.roles.includes("SALES") || actor.roles.includes("ADMIN"));

  return (
    <SchemaForm
      cycleId={cycle.id}
      schema={APPLICATION_FORM}
      initialData={data}
      canEdit={canEdit}
      submittedAt={cycle.application?.submittedAt?.toISOString() ?? null}
    />
  );
}
