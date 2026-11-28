import { parseIafCodes } from "@iinone/core/competence";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { statusOf, totals } from "@iinone/core/invoice";
import { safeZone, todayIn } from "@iinone/core/timezone";
import { need, refuseOperatorEmail, type Actor } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { LeadsService } from "../leads/leads.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";

/**
 * The client record.
 *
 * An organisation outlives any one certification — it is re-audited every three
 * years, may hold several schemes at once, and is a client long before the first
 * cycle exists. Reads here are one per screen of the client file; writes land on
 * the organisation and are recorded against every cycle it holds.
 */

export type OrgFields = {
  name: string;
  country?: string;
  address?: string;
  website?: string;
  sector?: string;
  naceCode?: string;
  iafCodes?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  billingEmail?: string;
  baseCurrency?: string;
};

/** Codes arrive as typed ("4, 12"); they are stored canonical, or left alone when not sent. */
const cleanCodes = <T extends { iafCodes?: string }>(f: T): T =>
  f.iafCodes === undefined ? f : { ...f, iafCodes: parseIafCodes(f.iafCodes).join(",") };

export type SiteInput = { name: string; address?: string; employees?: number; kind?: string; processes?: string };

const upcoming = () => ({ status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: new Date() } });

const found = <T>(row: T | null): T => {
  if (!row) throw new NotFoundException();
  return row;
};

@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
    private readonly auth: AuthService,
  ) {}

  /** The client register: every organisation, with its position and money owed. */
  async list(bodyId: string) {
    const db = this.prisma.scoped(bodyId);
    const body = await db.certificationBody.findFirst({ select: { timeZone: true } });
    const now = todayIn(safeZone(body?.timeZone));
    const [clients, invoices] = await Promise.all([
      db.organization.findMany({
        orderBy: { name: "asc" },
        include: {
          sites: { select: { employees: true } },
          cycles: { select: { state: true, estimatedValue: true }, orderBy: { createdAt: "desc" } },
          appointments: {
            where: upcoming(),
            orderBy: { start: "asc" },
            take: 1,
            select: { start: true, title: true },
          },
        },
      }),
      db.invoice.findMany({
        where: { kind: "INVOICE", status: "ISSUED" },
        include: { lines: true, payments: true, cycle: { select: { organizationId: true } } },
      }),
    ]);

    // Money outstanding, per client, from the same statusOf() the ledger uses —
    // so this column can never disagree with the receivables register.
    const owed = new Map<string, number>();
    for (const inv of invoices) {
      const t = totals(inv.lines, inv.payments, inv.fxRate);
      if (!["ISSUED", "OVERDUE", "PART_PAID"].includes(statusOf(inv, t, now))) continue;
      const key = inv.cycle.organizationId;
      owed.set(key, (owed.get(key) ?? 0) + t.balance);
    }

    return clients.map((c) => {
      const live = c.cycles.find((cy) => !["WITHDRAWN", "REFUSED"].includes(cy.state)) ?? c.cycles[0];
      return {
        id: c.id,
        name: c.name,
        sector: c.sector,
        country: c.country,
        contactName: c.contactName,
        contactEmail: c.contactEmail,
        baseCurrency: c.baseCurrency,
        sites: c.sites.length,
        employees: c.sites.reduce((n, s) => n + s.employees, 0),
        value: c.cycles.reduce((n, cy) => n + cy.estimatedValue, 0),
        balance: owed.get(c.id) ?? 0,
        state: live?.state ?? null,
        certified: c.cycles.some((cy) => cy.state === "CERTIFIED"),
        next: c.appointments[0] ?? null,
      };
    });
  }

  /** The header and tab counts every screen of the client file shares. */
  async header(bodyId: string, id: string) {
    return found(
      await this.prisma.scoped(bodyId).organization.findUnique({
        where: { id },
        include: {
          sites: { select: { id: true, employees: true } },
          cycles: {
            orderBy: { createdAt: "desc" },
            select: { id: true, state: true, expiryDate: true, certificate: { select: { status: true } } },
          },
          appointments: { where: upcoming(), select: { id: true } },
        },
      }),
    );
  }

  async overview(bodyId: string, id: string) {
    const client = found(
      await this.prisma.scoped(bodyId).organization.findUnique({
        where: { id },
        include: {
          cycles: {
            orderBy: { createdAt: "desc" },
            include: {
              owner: { select: { name: true } },
              certificate: true,
              auditEvents: { include: { findings: true } },
            },
          },
          users: { select: { id: true, name: true, email: true, passwordHash: true } },
          appointments: {
            where: upcoming(),
            orderBy: { start: "asc" },
            take: 3,
            include: { owner: { select: { name: true } } },
          },
        },
      }),
    );
    // The hash never leaves the API; the screen only needs to know whether one is set.
    const users = client.users.map(({ passwordHash, ...u }) => ({ ...u, active: Boolean(passwordHash) }));
    return { ...client, users };
  }

  sites(bodyId: string, id: string) {
    const db = this.prisma.scoped(bodyId);
    return Promise.all([
      db.site.findMany({ where: { organizationId: id }, orderBy: [{ isHeadOffice: "desc" }, { name: "asc" }] }),
      db.apr.findMany({ where: { cycle: { organizationId: id } }, select: { status: true } }),
    ]).then(([sites, aprs]) => ({ sites, aprs }));
  }

  cycles(bodyId: string, id: string) {
    return this.prisma.scoped(bodyId).certificationCycle.findMany({
      where: { organizationId: id },
      orderBy: { createdAt: "desc" },
      include: {
        owner: { select: { name: true } },
        certificate: true,
        stage: { select: { name: true } },
        auditEvents: { include: { findings: true } },
      },
    });
  }

  async billing(bodyId: string, id: string) {
    const db = this.prisma.scoped(bodyId);
    const [client, invoices] = await Promise.all([
      db.organization.findUnique({ where: { id }, select: { baseCurrency: true } }),
      db.invoice.findMany({
        where: { cycle: { organizationId: id } },
        orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
        include: { lines: true, payments: true, cycle: { select: { id: true, reference: true } } },
      }),
    ]);
    return { currency: found(client).baseCurrency, invoices };
  }

  async appointments(bodyId: string, id: string) {
    const db = this.prisma.scoped(bodyId);
    const [appointments, users, client, cycles] = await Promise.all([
      db.appointment.findMany({
        where: { organizationId: id },
        orderBy: { start: "asc" },
        include: {
          owner: { select: { name: true } },
          cycle: { select: { id: true, reference: true } },
          link: { select: { name: true } },
        },
      }),
      db.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
      db.organization.findUnique({ where: { id }, select: { id: true, name: true } }),
      db.certificationCycle.findMany({
        where: { organizationId: id },
        orderBy: { createdAt: "desc" },
        select: { id: true, reference: true, organizationId: true },
      }),
    ]);
    const owners = users
      .filter((u) => !u.roles.split(",").every((r) => r.trim() === "CLIENT"))
      .map((u) => ({ id: u.id, name: u.name }));
    const body = await db.certificationBody.findFirst({ select: { timeZone: true } });
    return { appointments, owners, client: found(client), cycles, bodyZone: body?.timeZone ?? "" };
  }

  activity(bodyId: string, id: string) {
    return this.prisma.scoped(bodyId).auditLog.findMany({
      where: { OR: [{ organizationId: id }, { cycle: { organizationId: id } }] },
      orderBy: { at: "desc" },
      take: 200,
      include: { actor: { select: { name: true } }, cycle: { select: { id: true, reference: true } } },
    });
  }

  /** Recorded against every cycle the client holds, so no file is missing it. */
  private async logForClient(db: ScopedPrisma, actor: Actor, organizationId: string, action: string) {
    const cycles = await db.certificationCycle.findMany({ where: { organizationId }, select: { id: true } });
    if (cycles.length === 0) {
      await db.auditLog.create({ data: { organizationId, actorId: actor.id, action } });
      return;
    }
    await db.auditLog.createMany({
      data: cycles.map((c) => ({ cycleId: c.id, organizationId, actorId: actor.id, action })),
    });
  }

  /**
   * A client on the books without a certification yet. With `openLead` it
   * takes the normal lead path instead, so a sales record and a client record
   * are never two different ways of holding the same thing.
   */
  async create(
    actor: Actor,
    input: OrgFields & { employees?: number; openLead?: boolean; standards?: string[]; source?: string },
  ) {
    const db = this.prisma.scoped(actor.bodyId);
    const { employees: raw, openLead, standards, source, ...given } = input;
    const fields = cleanCodes(given);
    const name = fields.name.trim();
    if (!name) throw new BadRequestException("A client needs a registered name.");
    const employees = Math.max(1, Number(raw ?? 1));
    fields.baseCurrency ||= (await db.certificationBody.findFirstOrThrow({ select: { baseCurrency: true } })).baseCurrency;

    if (openLead) {
      const { org } = await this.leads.createLead(db, {
        ...fields,
        name,
        employees,
        standards,
        source: source || "Added by hand",
        ownerId: actor.id,
        actorId: actor.id,
      });
      return { id: org.id };
    }

    const org = await db.organization.create({
      data: { ...fields, name, country: fields.country ?? "", sites: { create: { name: "Head office", employees, isHeadOffice: true } } },
    });
    await db.auditLog.create({
      data: { organizationId: org.id, actorId: actor.id, action: `Client added: ${org.name}` },
    });
    return { id: org.id };
  }

  async update(actor: Actor, id: string, fields: OrgFields) {
    const db = this.prisma.scoped(actor.bodyId);
    const name = fields.name.trim();
    if (!name) throw new BadRequestException("A client needs a registered name.");
    await db.organization.update({ where: { id }, data: { ...cleanCodes(fields), name } });
    await this.logForClient(db, actor, id, "Client details updated");
  }

  /** A second scheme, or the next three-year cycle, for a client already on file. */
  async openCycle(
    actor: Actor,
    organizationId: string,
    input: { source?: string; estimatedValue?: number; standards?: string[]; scopeStatement?: string },
  ) {
    const db = this.prisma.scoped(actor.bodyId);
    found(await db.organization.findUnique({ where: { id: organizationId }, select: { id: true } }));
    const [reference, firstStage] = await Promise.all([this.leads.nextReference(db), this.leads.firstStage(db)]);
    const cycle = await db.certificationCycle.create({
      data: {
        reference,
        organizationId,
        ownerId: actor.id,
        source: input.source ?? "",
        estimatedValue: Number(input.estimatedValue ?? 0),
        schemes: JSON.stringify((input.standards ?? []).map((scheme) => ({ scheme }))),
        scopeStatement: input.scopeStatement ?? "",
        stageId: firstStage?.id ?? null,
        stageEnteredAt: firstStage ? new Date() : null,
      },
    });
    await db.auditLog.create({
      data: { cycleId: cycle.id, organizationId, actorId: actor.id, action: "Cycle opened", toState: "LEAD" },
    });
    return { id: cycle.id };
  }

  /**
   * Sites feed the manday calculation on every cycle the organisation holds,
   * so the rules (exactly one head office, never the last site) live here and
   * every entry point — client record, cycle record, portal — comes through.
   */
  async addSite(db: ScopedPrisma, organizationId: string, input: SiteInput) {
    const name = input.name.trim();
    if (!name) throw new BadRequestException("A site needs a name.");
    found(await db.organization.findUnique({ where: { id: organizationId }, select: { id: true } }));
    // Exactly one head office, or the multi-site sample has nothing to hang off.
    const headOffices = await db.site.count({ where: { organizationId, isHeadOffice: true } });
    return db.site.create({
      data: {
        organizationId,
        name,
        address: input.address ?? "",
        employees: Math.max(0, Number(input.employees ?? 0)),
        isHeadOffice: input.kind === "HEAD_OFFICE" && headOffices === 0,
        temporary: input.kind === "TEMPORARY",
        processes: input.processes ?? "",
      },
    });
  }

  /** Never the last site: the duration tables need a headcount to sit on. */
  async removeSite(db: ScopedPrisma, organizationId: string, siteId: string) {
    const site = found(await db.site.findFirst({ where: { id: siteId, organizationId } }));
    const remaining = await db.site.count({ where: { organizationId, id: { not: siteId } } });
    if (remaining === 0)
      throw new BadRequestException("The last site cannot be removed — the duration tables need it.");
    await db.site.delete({ where: { id: siteId } });
    return site;
  }

  async addClientSite(actor: Actor, organizationId: string, input: SiteInput) {
    const db = this.prisma.scoped(actor.bodyId);
    const site = await this.addSite(db, organizationId, input);
    await this.logForClient(db, actor, organizationId, `Site added: ${site.name}`);
    return { id: site.id };
  }

  async removeClientSite(actor: Actor, organizationId: string, siteId: string) {
    const db = this.prisma.scoped(actor.bodyId);
    const site = await this.removeSite(db, organizationId, siteId);
    await this.logForClient(db, actor, organizationId, `Site removed: ${site.name}`);
  }

  /**
   * Opens the portal to the organisation's named contact: a CLIENT user scoped
   * to them, and an invite to choose a password. Email is globally unique, so
   * it is checked across every body.
   */
  async invite(actor: Actor, organizationId: string) {
    need(actor, ["ADMIN", "SALES", "SCHEME_MANAGER"], "Inviting a client to the portal");
    const db = this.prisma.scoped(actor.bodyId);
    const org = found(await db.organization.findUnique({ where: { id: organizationId } }));
    const email = org.contactEmail.trim().toLowerCase();
    if (!email.includes("@")) throw new BadRequestException("Add a contact email address to the client first.");
    if (await this.prisma.user.findUnique({ where: { email } }))
      throw new BadRequestException("That email address already has an account.");
    refuseOperatorEmail(email);

    const user = await db.user.create({
      data: { name: org.contactName || org.name, email, roles: "CLIENT", organizationId },
    });
    await this.auth.sendAuthLink(user.id, "INVITE");
    await db.auditLog.create({
      data: {
        actorId: actor.id,
        action: "Client invited to the portal",
        detail: `${user.name} <${email}> — ${org.name}`,
      },
    });
    return { userId: user.id };
  }
}
