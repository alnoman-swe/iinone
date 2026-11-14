import { BadRequestException, Injectable } from "@nestjs/common";
import type { State } from "@iinone/core/domain";
import type { Actor } from "../auth/auth.guard.js";
import { CyclesService } from "../cycles/cycles.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

export type StageFields = {
  name?: string;
  probability?: number;
  pen?: string;
  kind?: string;
  mapsToState?: string;
  wipLimit?: number;
  staleAfter?: number;
  guidance?: string;
};

export type LeadEdit = {
  ownerId?: string;
  estimatedValue?: number;
  source?: string;
  nextAction?: string;
  nextActionAt?: string;
  lostReason?: string;
  scopeStatement?: string;
  standards?: string[];
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
};

/** The column fields, read once so create and update cannot drift apart. */
const stageData = (f: StageFields) => ({
  name: f.name?.trim() || "Untitled",
  probability: Math.min(100, Math.max(0, Number(f.probability ?? 0))),
  pen: f.pen || "blue",
  kind: f.kind || "OPEN",
  mapsToState: f.mapsToState ?? "",
  wipLimit: Math.max(0, Number(f.wipLimit ?? 0)),
  staleAfter: Math.max(0, Number(f.staleAfter ?? 0)),
  guidance: f.guidance ?? "",
});

/** The sales board. Moving a card is commercial, but a column mapped to a state drives the real transition. */
@Injectable()
export class PipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cycles: CyclesService,
  ) {}

  private sales(actor: Actor, verb: string) {
    if (!actor.roles.includes("SALES") && !actor.roles.includes("ADMIN"))
      throw new BadRequestException(`Only Business Development or an administrator can ${verb} leads.`);
    return this.prisma.scoped(actor.bodyId);
  }

  async board(actor: Actor) {
    const db = this.prisma.scoped(actor.bodyId);
    const [stages, cycles, users] = await Promise.all([
      db.pipelineStage.findMany({ where: { archived: false }, orderBy: { order: "asc" } }),
      db.certificationCycle.findMany({
        where: { stageId: { not: null } },
        include: { organization: true, owner: true },
        orderBy: { stageEnteredAt: "asc" },
      }),
      db.user.findMany({ orderBy: { name: "asc" } }),
    ]);
    return { stages, cycles, users };
  }

  /** A blocked transition leaves the card where it was and says why. */
  async moveLead(actor: Actor, cycleId: string, stageId: string) {
    const db = this.sales(actor, "move");
    const [stage, cycle] = await Promise.all([
      db.pipelineStage.findUniqueOrThrow({ where: { id: stageId } }),
      db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } }),
    ]);
    if (cycle.stageId === stageId) return;
    if (stage.mapsToState && stage.mapsToState !== cycle.state)
      await this.cycles.transition(actor, cycleId, stage.mapsToState as State);
    await db.certificationCycle.update({ where: { id: cycleId }, data: { stageId, stageEnteredAt: new Date() } });
    await db.auditLog.create({ data: { cycleId, actorId: actor.id, action: `Moved to ${stage.name} on the sales board` } });
  }

  async updateLead(actor: Actor, cycleId: string, e: LeadEdit) {
    const db = this.sales(actor, "edit");
    if (e.ownerId) await db.user.findUniqueOrThrow({ where: { id: e.ownerId }, select: { id: true } });
    const cycle = await db.certificationCycle.update({
      where: { id: cycleId },
      data: {
        ownerId: e.ownerId || null,
        estimatedValue: Number(e.estimatedValue ?? 0),
        source: e.source ?? "",
        nextAction: e.nextAction ?? "",
        nextActionAt: e.nextActionAt ? new Date(e.nextActionAt) : null,
        lostReason: e.lostReason ?? "",
        scopeStatement: e.scopeStatement ?? "",
        schemes: JSON.stringify((e.standards ?? []).map((scheme) => ({ scheme }))),
      },
    });
    await db.organization.update({
      where: { id: cycle.organizationId },
      data: { contactName: e.contactName ?? "", contactEmail: e.contactEmail ?? "", contactPhone: e.contactPhone ?? "" },
    });
    await db.auditLog.create({ data: { cycleId, actorId: actor.id, action: "Lead details updated" } });
  }

  async createStage(actor: Actor, f: StageFields) {
    const db = this.sales(actor, "configure the board for");
    const last = await db.pipelineStage.findFirst({ orderBy: { order: "desc" } });
    const stage = await db.pipelineStage.create({ data: { ...stageData(f), order: (last?.order ?? 0) + 1 } });
    return { id: stage.id };
  }

  async updateStage(actor: Actor, id: string, f: StageFields) {
    await this.sales(actor, "configure the board for").pipelineStage.update({ where: { id }, data: stageData(f) });
  }

  /** Swaps order with the neighbour, so the board never has duplicate positions. */
  async reorderStage(actor: Actor, id: string, direction: "up" | "down") {
    const db = this.sales(actor, "configure the board for");
    const stages = await db.pipelineStage.findMany({ where: { archived: false }, orderBy: { order: "asc" } });
    const i = stages.findIndex((s) => s.id === id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= stages.length) return;
    await db.$transaction([
      db.pipelineStage.update({ where: { id: stages[i].id }, data: { order: stages[j].order } }),
      db.pipelineStage.update({ where: { id: stages[j].id }, data: { order: stages[i].order } }),
    ]);
  }

  async archiveStage(actor: Actor, id: string) {
    const db = this.sales(actor, "configure the board for");
    const held = await db.certificationCycle.count({ where: { stageId: id } });
    if (held > 0) throw new BadRequestException(`${held} lead(s) sit in this column. Move them out before removing it.`);
    const remaining = await db.pipelineStage.count({ where: { archived: false } });
    if (remaining <= 1) throw new BadRequestException("The board needs at least one column.");
    await db.pipelineStage.update({ where: { id }, data: { archived: true } });
  }
}
