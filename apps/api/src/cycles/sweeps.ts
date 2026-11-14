import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { BOOTSTRAP_TEMPLATES } from "@iinone/core/bootstrap";
import { safeZone } from "@iinone/core/timezone";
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
  private first?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cycles: CyclesService,
    private readonly invoices: InvoicesService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), HOUR).unref();
    // A deployment restarted more often than hourly would otherwise never sweep.
    this.first = setTimeout(() => void this.run(), 60_000).unref();
    void this.ensureTemplates().catch((e) => this.logger.error(`templates: ${(e as Error).message}`));
  }

  /**
   * A form the workflow now depends on (the audit plan, say) reaches bodies
   * created before it shipped. Only missing keys are added: a template a body
   * has edited or archived is never touched, because (bodyId, key) is unique.
   */
  async ensureTemplates() {
    const bodies = await this.prisma.certificationBody.findMany({ select: { id: true } });
    if (bodies.length === 0) return;
    const { count } = await this.prisma.formTemplate.createMany({
      data: bodies.flatMap(({ id }) => BOOTSTRAP_TEMPLATES.map((t) => ({ ...t, bodyId: id }))),
      skipDuplicates: true,
    });
    if (count) this.logger.log(`Added ${count} missing standard form template(s)`);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
    clearTimeout(this.first);
  }

  async run() {
    const bodies = await this.prisma.certificationBody.findMany({ where: { suspendedAt: null }, select: { id: true, timeZone: true } });
    for (const { id, timeZone } of bodies) {
      const zone = safeZone(timeZone);
      // An empty id logs as "the system" (actorId null), never as a person.
      const actor: Actor = { id: "", name: "Scheduled sweep", email: "", roles: ["ADMIN"], bodyId: id, organizationId: null, timeZone: "", zone, bodyZone: zone, activitySeenAt: null, superAdmin: false };
      // Each on its own: one bad invoice must not stop certificates expiring.
      for (const [name, sweep] of [
        ["dunning", () => this.invoices.runDunning(actor)],
        ["audit notices", () => this.cycles.runAuditNotices(actor)],
        ["certificate expiry", () => this.cycles.expireCertificates(actor)],
      ] as const) {
        try {
          await sweep();
        } catch (e) {
          this.logger.error(`body ${id}, ${name}: ${(e as Error).message}`);
        }
      }
    }
  }
}
