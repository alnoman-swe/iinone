import { BadRequestException, Injectable } from "@nestjs/common";
import { competenceFlags, FUNCTIONS, holds, IAF_CODES, RECORD_KINDS, standing, type Fn } from "@iinone/core/competence";
import { parseRoles, SCHEME_NAMES } from "@iinone/core/domain";
import { need, type Actor } from "../auth/auth.guard.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";

/**
 * Competence management (ISO 17021-1 §7.1, §7.2): IAF code allocations and the
 * evidence behind them. The verdicts are pure and live in @iinone/core/competence;
 * this is the record and its history in the audit log.
 */

const MANAGERS = ["SCHEME_MANAGER", "ADMIN"] as const;
const YEAR = 365 * 86_400_000;

const day = (s: string | undefined) => {
  if (!s) return null;
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${s} is not a date.`);
  return d;
};
const cut = (v: unknown, n = 2000) => String(v ?? "").trim().slice(0, n);

export type GrantInput = { scheme: string; iafCodes: number[]; function: string; basis?: string; expiresAt?: string };
export type RecordInput = {
  kind: string;
  title?: string;
  date: string;
  expiresAt?: string;
  provider?: string;
  hours?: number;
  scheme?: string;
  iafCode?: number;
  outcome?: string;
  rating?: number;
  assessorId?: string;
  auditEventId?: string;
  notes?: string;
};

@Injectable()
export class CompetenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  private manage(actor: Actor) {
    need(actor, [...MANAGERS], "Managing competence");
    return this.db(actor);
  }

  private log(db: ScopedPrisma, actor: Actor, action: string, detail = "") {
    return db.auditLog.create({ data: { cycleId: null, actorId: actor.id, action, detail } });
  }

  private async intervals(db: ScopedPrisma) {
    const b = await this.settings.body(db);
    return { witnessMonths: b.witnessIntervalMonths, evaluationMonths: b.evaluationIntervalMonths };
  }

  /** A foreign or client user id fails here: the scoped read cannot see it, and clients are not staff. */
  private async staffMember(db: ScopedPrisma, id: string) {
    const u = await db.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, organizationId: true } });
    if (u.organizationId) throw new BadRequestException("Competence is kept for staff, not client users.");
    return u;
  }

  /**
   * Every staff member with their standing, and — when a standard and code are
   * asked for — whether they may audit or review it. The finder answers "who can
   * I send to this client?" without opening anyone's file.
   */
  async register(actor: Actor, q: { scheme?: string; code?: number; fn?: string }) {
    const db = this.db(actor);
    const [users, intervals] = await Promise.all([
      db.user.findMany({
        where: { organizationId: null, NOT: { roles: "" } },
        orderBy: { name: "asc" },
        include: {
          allocations: true,
          competenceRecords: { select: { kind: true, date: true, expiresAt: true, outcome: true, title: true, rating: true } },
        },
      }),
      this.intervals(db),
    ]);
    const fn: Fn = q.fn === "REVIEW" ? "REVIEW" : "AUDIT";
    const asking = Boolean(q.scheme && q.code);
    const now = new Date();
    return {
      intervals,
      people: users.map((u) => {
        const roles = parseRoles(u.roles);
        const flags = competenceFlags({ roles, records: u.competenceRecords, allocations: u.allocations }, intervals, now);
        const last = (kind: string) =>
          u.competenceRecords.filter((r) => r.kind === kind).reduce<Date | null>((m, r) => (!m || r.date > m ? r.date : m), null);
        const live = u.allocations.filter((a) => !a.withdrawnAt && (!a.expiresAt || a.expiresAt > now));
        return {
          id: u.id,
          name: u.name,
          roles,
          competences: u.competences,
          codes: [...new Set(live.map((a) => a.iafCode))].sort((a, b) => a - b),
          inducted: u.competenceRecords.some((r) => r.kind === "INDUCTION"),
          lastWitness: last("WITNESS"),
          lastEvaluation: last("EVALUATION"),
          flags,
          standing: standing(flags),
          qualified: asking ? holds(u.allocations, q.scheme!, q.code!, fn, now) : null,
        };
      }),
    };
  }

  /** One person's competence file, with what they have actually done in the last year. */
  async person(actor: Actor, id: string) {
    const db = this.db(actor);
    const since = new Date(Date.now() - YEAR);
    const [user, intervals, staff, team, reviews] = await Promise.all([
      db.user.findUniqueOrThrow({
        where: { id },
        include: {
          allocations: { include: { grantedBy: { select: { name: true } } }, orderBy: [{ withdrawnAt: "asc" }, { scheme: "asc" }, { iafCode: "asc" }] },
          competenceRecords: { include: { assessor: { select: { name: true } } }, orderBy: { date: "desc" } },
        },
      }),
      this.intervals(db),
      db.user.findMany({ where: { organizationId: null, NOT: { roles: "" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.auditTeamMember.findMany({
        where: { userId: id },
        include: {
          auditEvent: {
            select: {
              id: true,
              type: true,
              status: true,
              mandays: true,
              actualEnd: true,
              plannedStart: true,
              team: { select: { role: true } },
              days: { select: { days: true } },
              findings: { select: { type: true } },
              cycle: { select: { id: true, reference: true, organization: { select: { name: true } } } },
            },
          },
        },
      }),
      db.review.findMany({ where: { reviewerId: id, completedAt: { not: null } }, select: { type: true, completedAt: true } }),
    ]);
    if (user.organizationId) throw new BadRequestException("Competence is kept for staff, not client users.");

    const roles = parseRoles(user.roles);
    const flags = competenceFlags({ roles, records: user.competenceRecords, allocations: user.allocations }, intervals);

    // Performance: the record of work, read from the audits and reviews themselves.
    const done = team.filter((m) => m.auditEvent.status === "COMPLETE");
    const recent = done.filter((m) => (m.auditEvent.actualEnd ?? new Date(0)) >= since);
    const share = (m: (typeof team)[number]) => {
      const e = m.auditEvent;
      const days = e.days.length ? e.days.reduce((n, d) => n + d.days, 0) : e.mandays;
      const paid = e.team.filter((t) => t.role !== "OBSERVER").length || 1;
      return m.role === "OBSERVER" ? 0 : days / paid;
    };
    const findings = { MAJOR: 0, MINOR: 0, OFI: 0 } as Record<string, number>;
    for (const m of recent) for (const f of m.auditEvent.findings) findings[f.type] = (findings[f.type] ?? 0) + 1;
    const performance = {
      audits12m: recent.length,
      led12m: recent.filter((m) => m.role === "TEAM_LEADER").length,
      days12m: Math.round(recent.reduce((n, m) => n + share(m), 0) * 10) / 10,
      findings12m: findings,
      reviews12m: reviews.filter((r) => r.completedAt! >= since && ["TECHNICAL", "DECISION"].includes(r.type)).length,
      auditsAllTime: done.length,
      ratings: user.competenceRecords.filter((r) => r.kind === "EVALUATION" && r.rating).map((r) => ({ date: r.date, rating: r.rating! })),
    };

    // The visits they sat on, newest first, for linking a witness assessment to one.
    const visits = team
      .map((m) => ({
        id: m.auditEvent.id,
        label: `${m.auditEvent.cycle.reference} · ${m.auditEvent.cycle.organization.name} · ${m.auditEvent.type}`,
        at: m.auditEvent.actualEnd ?? m.auditEvent.plannedStart,
        role: m.role,
      }))
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));

    return { user, roles, flags, standing: standing(flags), intervals, staff, performance, visits };
  }

  /** Several codes at once, the way a panel actually approves them. Codes already held live are skipped. */
  async grant(actor: Actor, userId: string, f: GrantInput) {
    const db = this.manage(actor);
    const user = await this.staffMember(db, userId);
    if (!(f.scheme in SCHEME_NAMES)) throw new BadRequestException("Choose a standard.");
    if (!(f.function in FUNCTIONS)) throw new BadRequestException("Choose what the allocation is for.");
    const codes = [...new Set(f.iafCodes)].filter((c) => c in IAF_CODES);
    if (!codes.length) throw new BadRequestException("Tick at least one IAF code.");
    const basis = cut(f.basis);
    if (!basis) throw new BadRequestException("Record the basis: how this person demonstrated competence in these codes.");
    const expiresAt = day(f.expiresAt);
    const held = await db.iafAllocation.findMany({ where: { userId, scheme: f.scheme, function: f.function, withdrawnAt: null }, select: { iafCode: true, expiresAt: true } });
    const live = new Set(held.filter((h) => !h.expiresAt || h.expiresAt > new Date()).map((h) => h.iafCode));
    const fresh = codes.filter((c) => !live.has(c));
    if (!fresh.length) throw new BadRequestException("These codes are already allocated.");
    await db.iafAllocation.createMany({
      data: fresh.map((iafCode) => ({ userId, scheme: f.scheme, iafCode, function: f.function, basis, expiresAt, grantedById: actor.id })),
    });
    await this.log(
      db,
      actor,
      "IAF codes allocated",
      `${user.name}: ${SCHEME_NAMES[f.scheme]} IAF ${fresh.join(", ")} for ${FUNCTIONS[f.function as Fn].toLowerCase()} (IAF MD 2)`,
    );
    return { granted: fresh.length };
  }

  async withdraw(actor: Actor, id: string, reason: string) {
    const db = this.manage(actor);
    const why = cut(reason, 500);
    if (!why) throw new BadRequestException("Say why the allocation is withdrawn.");
    const a = await db.iafAllocation.findUniqueOrThrow({ where: { id }, include: { user: { select: { name: true } } } });
    if (a.withdrawnAt) throw new BadRequestException("Already withdrawn.");
    await db.iafAllocation.update({ where: { id }, data: { withdrawnAt: new Date(), withdrawnReason: why } });
    await this.log(db, actor, "IAF allocation withdrawn", `${a.user.name}: ${SCHEME_NAMES[a.scheme] ?? a.scheme} IAF ${a.iafCode}. ${why}`);
    return { userId: a.userId };
  }

  async addRecord(actor: Actor, userId: string, f: RecordInput) {
    const db = this.manage(actor);
    const user = await this.staffMember(db, userId);
    if (!(f.kind in RECORD_KINDS)) throw new BadRequestException("Unknown record type.");
    const kind = f.kind as keyof typeof RECORD_KINDS;
    const date = day(f.date);
    if (!date) throw new BadRequestException("Give the date.");
    const title = cut(f.title, 200) || RECORD_KINDS[kind];
    if (f.assessorId) {
      if (f.assessorId === userId) throw new BadRequestException("Nobody witnesses or evaluates themselves.");
      await this.staffMember(db, f.assessorId);
    }
    if (kind === "WITNESS" && !f.assessorId) throw new BadRequestException("Name who witnessed the audit.");
    if (kind === "WITNESS" && !["SATISFACTORY", "IMPROVE", "UNSATISFACTORY"].includes(f.outcome ?? "")) throw new BadRequestException("Record the witness outcome.");
    if (kind === "EVALUATION" && !(Number.isInteger(f.rating) && f.rating! >= 1 && f.rating! <= 5)) throw new BadRequestException("Rate the evaluation from 1 to 5.");
    if (f.auditEventId) {
      // Only a visit this person actually sat on can be the one witnessed.
      const sat = await db.auditTeamMember.findFirst({ where: { userId, auditEventId: f.auditEventId }, select: { id: true } });
      if (!sat) throw new BadRequestException("That audit is not one this person was on.");
    }
    await db.competenceRecord.create({
      data: {
        userId,
        kind,
        title,
        date,
        expiresAt: day(f.expiresAt),
        provider: cut(f.provider, 200),
        hours: Math.max(0, Number(f.hours) || 0),
        scheme: f.scheme && f.scheme in SCHEME_NAMES ? f.scheme : "",
        iafCode: f.iafCode && f.iafCode in IAF_CODES ? f.iafCode : null,
        outcome: kind === "WITNESS" ? f.outcome! : "",
        rating: kind === "EVALUATION" ? f.rating! : null,
        assessorId: f.assessorId || null,
        auditEventId: f.auditEventId || null,
        notes: cut(f.notes, 5000),
      },
    });
    await this.log(db, actor, `${RECORD_KINDS[kind]} recorded`, `${user.name}: ${title} (ISO 17021-1 §7.2)`);
  }

  async removeRecord(actor: Actor, id: string) {
    const db = this.manage(actor);
    const r = await db.competenceRecord.findUniqueOrThrow({ where: { id }, include: { user: { select: { name: true } } } });
    await db.competenceRecord.delete({ where: { id } });
    await this.log(db, actor, `${RECORD_KINDS[r.kind as keyof typeof RECORD_KINDS] ?? r.kind} removed`, `${r.user.name}: ${r.title}`);
    return { userId: r.userId };
  }
}
