import { Injectable } from "@nestjs/common";
import { safeZone, todayIn } from "@iinone/core/timezone";
import type { ScopedPrisma } from "../prisma/prisma.service.js";

/**
 * One way to create a lead.
 *
 * Several doors open onto the same act — staff typing a name into the board or
 * the client register, a stranger filling in the public enquiry form, a stranger
 * booking an introductory call. The reference number, the head office site and
 * the landing column have to come out identical whichever door was used.
 *
 * The audit row is written with `actorId: null` on the public paths: attributing
 * a website enquiry to whichever staff account happened to answer would put a
 * false name in an ISO 17021-1 record.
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
  /** Defaults to the body's own base currency. */
  baseCurrency?: string;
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

@Injectable()
export class LeadsService {
  /**
   * Sequential per year, from the highest reference already issued this year —
   * not a row count, which collides the moment anything is deleted or imported.
   */
  async nextReference(db: ScopedPrisma): Promise<string> {
    // Each body numbers its own register, under its own name.
    const { slug, timeZone } = await db.certificationBody.findFirstOrThrow({ select: { slug: true, timeZone: true } });
    const prefix = `${slug.toUpperCase()}-${todayIn(safeZone(timeZone)).getUTCFullYear()}-`;
    const last = await db.certificationCycle.findFirst({
      where: { reference: { startsWith: prefix } },
      orderBy: { reference: "desc" },
      select: { reference: true },
    });
    const seq = last ? Number(last.reference.slice(prefix.length)) : 0;
    return `${prefix}${String((Number.isFinite(seq) ? seq : 0) + 1).padStart(4, "0")}`;
  }

  /** The first open column of the sales board, where every new cycle lands. */
  firstStage(db: ScopedPrisma) {
    return db.pipelineStage.findFirst({ where: { archived: false }, orderBy: { order: "asc" } });
  }

  async createLead(db: ScopedPrisma, input: LeadInput) {
    const org = await db.organization.create({
      data: {
        name: input.name,
        country: input.country ?? "",
        sector: input.sector ?? "",
        address: input.address ?? "",
        website: input.website ?? "",
        contactName: input.contactName ?? "",
        contactEmail: input.contactEmail ?? "",
        contactPhone: input.contactPhone ?? "",
        baseCurrency: input.baseCurrency || (await db.certificationBody.findFirstOrThrow({ select: { baseCurrency: true } })).baseCurrency,
        sites: {
          create: { name: "Head office", employees: Math.max(1, Number(input.employees ?? 1)), isHeadOffice: true },
        },
      },
    });

    const [reference, firstStage] = await Promise.all([this.nextReference(db), this.firstStage(db)]);
    const cycle = await db.certificationCycle.create({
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

    await db.auditLog.create({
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
}
