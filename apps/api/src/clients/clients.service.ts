import { Injectable } from "@nestjs/common";
import type { ClientSummary } from "@iinone/core/contracts";
import { statusOf, totals } from "@iinone/core/invoice";
import { PrismaService } from "../prisma/prisma.service.js";

@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The client register: every organisation, with its position and money owed. */
  async list(bodyId: string): Promise<ClientSummary[]> {
    const db = this.prisma.scoped(bodyId);
    const now = new Date();
    const [clients, invoices] = await Promise.all([
      db.organization.findMany({
        orderBy: { name: "asc" },
        include: {
          sites: { select: { employees: true } },
          cycles: { select: { state: true, estimatedValue: true }, orderBy: { createdAt: "desc" } },
          appointments: {
            where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: now } },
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
      const next = c.appointments[0];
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
        next: next ? { start: next.start.toISOString(), title: next.title } : null,
      };
    });
  }
}
