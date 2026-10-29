import { prisma } from "./db.ts";

/**
 * One way to create a lead.
 *
 * Three doors now open onto the same act — an administrator typing a name into
 * the board, a stranger filling in the public enquiry form, and a stranger
 * booking an introductory call. The reference number, the head office site and
 * the landing column have to come out identical whichever door was used, so
 * they are minted here rather than three times over.
 *
 * The audit row is written with `actorId: null` on the public paths: attributing
 * a website enquiry to whichever staff account happened to answer the cookie
 * would put a false name in an ISO 17021-1 record.
 */

export type LeadInput = {
  name: string;
  country?: string;
  sector?: string;
  address?: string;
  website?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  employees?: number;
  source?: string;
  estimatedValue?: number;
  standards?: string[];
  scopeStatement?: string;
  ownerId?: string | null;
  nextAction?: string;
  nextActionAt?: Date | null;
  /** Null for the public forms — nobody was signed in. */
  actorId?: string | null;
  /** Appended to the audit row, e.g. "via the public enquiry form". */
  via?: string;
};

/**
 * Sequential per year, matching every other reference in the register.
 *
 * Taken from the highest reference already issued this year, not from a row
 * count: counting collides the moment anything is deleted or imported with a
 * reference of its own, and `reference` is unique — so the collision surfaces
 * as an exception, on a form a stranger is filling in.
 */
export async function nextReference(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `IINONE-${year}-`;

  const last = await prisma.certificationCycle.findFirst({
    where: { reference: { startsWith: prefix } },
    orderBy: { reference: "desc" },
    select: { reference: true },
  });

  const seq = last ? Number(last.reference.slice(prefix.length)) : 0;
  return `${prefix}${String((Number.isFinite(seq) ? seq : 0) + 1).padStart(4, "0")}`;
}

/**
 * An organisation already on file with this contact email, if there is one.
 *
 * ponytail: scans every organisation and compares in JS, because SQLite has no
 * case-insensitive `mode` in Prisma. Fine at a few thousand clients; store a
 * lowercased email column and index it if the register ever gets big.
 */
export async function findOrganizationByEmail(email: string) {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  const orgs = await prisma.organization.findMany({
    where: { OR: [{ contactEmail: { not: "" } }, { billingEmail: { not: "" } }] },
    select: { id: true, name: true, contactEmail: true, billingEmail: true },
  });
  return (
    orgs.find(
      (o) =>
        o.contactEmail.trim().toLowerCase() === clean ||
        o.billingEmail.trim().toLowerCase() === clean,
    ) ?? null
  );
}

export async function createLead(input: LeadInput) {
  const org = await prisma.organization.create({
    data: {
      name: input.name,
      country: input.country ?? "",
      sector: input.sector ?? "",
      address: input.address ?? "",
      website: input.website ?? "",
      contactName: input.contactName ?? "",
      contactEmail: input.contactEmail ?? "",
      contactPhone: input.contactPhone ?? "",
      sites: {
        create: {
          name: "Head office",
          employees: Math.max(1, Number(input.employees ?? 1)),
          isHeadOffice: true,
        },
      },
    },
  });

  const [reference, firstStage] = await Promise.all([
    nextReference(),
    prisma.pipelineStage.findFirst({ where: { archived: false }, orderBy: { order: "asc" } }),
  ]);

  const cycle = await prisma.certificationCycle.create({
    data: {
      reference,
      organizationId: org.id,
      ownerId: input.ownerId ?? null,
      source: input.source ?? "",
      estimatedValue: Number(input.estimatedValue ?? 0),
      schemes: JSON.stringify((input.standards ?? []).map((scheme) => ({ scheme }))),
      scopeStatement: input.scopeStatement ?? "",
      stageId: firstStage?.id ?? null,
      stageEnteredAt: firstStage ? new Date() : null,
      nextAction: input.nextAction ?? "",
      nextActionAt: input.nextActionAt ?? null,
    },
  });

  await prisma.auditLog.create({
    data: {
      cycleId: cycle.id,
      organizationId: org.id,
      actorId: input.actorId ?? null,
      action: "Lead created",
      toState: "LEAD",
      detail: input.via ?? "",
    },
  });

  return { org, cycle };
}
