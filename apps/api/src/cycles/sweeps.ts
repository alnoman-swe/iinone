import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import type { Actor } from "../auth/auth.guard.js";
import { InvoicesService } from "../invoices/invoices.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { CyclesService } from "./cycles.service.js";

const HOUR = 3_600_000;

/**
 * Runs the dunning, audit-notice and certificate-expiry sweeps for every active body, hourly.
 * Both claim a row before sending, so a tick is a no-op when nothing is due
 * and two API instances ticking together cannot double-send.
 * ponytail: in-process timer; move to a real job runner if sweeps get slow.
 */
@Injectable()
export class Sweeps implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("Sweeps");
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cycles: CyclesService,
    private readonly invoices: InvoicesService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), HOUR).unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async run() {
    const bodies = await this.prisma.certificationBody.findMany({ where: { suspendedAt: null }, select: { id: true } });
    for (const { id } of bodies) {
      // An empty id logs as "the system" (actorId null), never as a person.
      const actor: Actor = { id: "", name: "Scheduled sweep", email: "", roles: ["ADMIN"], bodyId: id, organizationId: null, timeZone: "UTC", activitySeenAt: null, superAdmin: false };
      try {
        await this.invoices.runDunning(actor);
        await this.cycles.runAuditNotices(actor);
        await this.cycles.expireCertificates(actor);
      } catch (e) {
        this.logger.error(`body ${id}: ${(e as Error).message}`);
      }
    }
  }
}
