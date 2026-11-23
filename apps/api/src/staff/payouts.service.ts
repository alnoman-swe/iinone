import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { AUDIT_TYPES, REVIEW_TYPES } from "@iinone/core/domain";
import { accruals, EARNING_STATUSES, NEXT_STATUS, PAID_REVIEW_TYPES, totalsByCurrency, type EarningStatus, type Rates } from "@iinone/core/payouts";
import { canEditSettings } from "@iinone/core/settings-access";
import type { Actor } from "../auth/auth.guard.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";

/**
 * Money out: what auditors, reviewers and business development are owed.
 * Lines are raised from completed work by `accrue` (idempotent: each has a
 * source key), approved, then paid in a run. Paid is final; a mistake after
 * that is corrected with an adjustment line, the way an invoice is credited.
 * Administrators run it; anyone may read their own statement.
 */

const RATES = { auditDayRate: true, reviewFee: true, commissionPercent: true } as const;
const cut = (v: unknown, n = 500) => String(v ?? "").trim().slice(0, n);
const day = (s: string | undefined, fallback: Date) => {
  if (!s) return fallback;
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${s} is not a date.`);
  return d;
};
const money = (n: unknown) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0 || v > 1e9) throw new BadRequestException("Rates must be zero or more.");
  return Math.round(v * 100) / 100;
};

@Injectable()
export class PayoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private admin(actor: Actor) {
    if (!canEditSettings(actor.roles)) throw new ForbiddenException("Not permitted: certification administrators run payouts.");
    return this.prisma.scoped(actor.bodyId);
  }

  private log(db: ScopedPrisma, actor: Actor, action: string, detail = "") {
    return db.auditLog.create({ data: { cycleId: null, actorId: actor.id, action, detail } });
  }

  /**
   * Raises every line completed work has earned and the ledger does not hold
   * yet. Safe to run on every visit to the register: the unique source key
   * means a second run, or two at once, raises nothing twice.
   */
  async accrue(db: ScopedPrisma) {
    const paidUsers = await db.user.findMany({
      where: { OR: [{ auditDayRate: { gt: 0 } }, { reviewFee: { gt: 0 } }, { commissionPercent: { gt: 0 } }] },
      select: { id: true, ...RATES },
    });
    const ids = paidUsers.map((u) => u.id);
    if (!ids.length) return 0;
    const rates = new Map<string, Rates>(paidUsers.map((u) => [u.id, u]));
    const [body, taken, visits, reviews, payments] = await Promise.all([
      this.settings.body(db),
      db.earning.findMany({ where: { userId: { in: ids } }, select: { sourceKey: true } }),
      db.auditEvent.findMany({
        where: { status: "COMPLETE", team: { some: { userId: { in: ids } } } },
        select: {
          id: true,
          type: true,
          mandays: true,
          actualEnd: true,
          createdAt: true,
          cycleId: true,
          team: { select: { userId: true, role: true } },
          days: { select: { days: true } },
          cycle: { select: { reference: true, organization: { select: { name: true } } } },
        },
      }),
      db.review.findMany({
        where: { reviewerId: { in: ids }, completedAt: { not: null }, type: { in: PAID_REVIEW_TYPES } },
        select: { id: true, type: true, reviewerId: true, completedAt: true, cycleId: true, cycle: { select: { reference: true, organization: { select: { name: true } } } } },
      }),
      db.payment.findMany({
        where: { invoice: { kind: "INVOICE", cycle: { ownerId: { in: ids } } } },
        select: {
          id: true,
          amount: true,
          method: true,
          receivedAt: true,
          invoice: { select: { number: true, currency: true, cycleId: true, cycle: { select: { ownerId: true, organization: { select: { name: true } } } } } },
        },
      }),
    ]);
    const lines = accruals({
      baseCurrency: body.baseCurrency,
      rates,
      taken: new Set(taken.map((t) => t.sourceKey)),
      visits: visits.map((v) => ({
        id: v.id,
        cycleId: v.cycleId,
        label: `${AUDIT_TYPES[v.type as keyof typeof AUDIT_TYPES] ?? v.type} audit · ${v.cycle.organization.name} (${v.cycle.reference})`,
        completedAt: v.actualEnd ?? v.createdAt,
        days: v.days.length ? v.days.reduce((n, d) => n + d.days, 0) : v.mandays,
        team: v.team,
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        cycleId: r.cycleId,
        type: r.type,
        reviewerId: r.reviewerId,
        completedAt: r.completedAt!,
        label: `${REVIEW_TYPES[r.type as keyof typeof REVIEW_TYPES] ?? r.type} · ${r.cycle.organization.name} (${r.cycle.reference})`,
      })),
      receipts: payments.map((p) => ({
        id: p.id,
        cycleId: p.invoice.cycleId,
        amount: p.amount,
        currency: p.invoice.currency,
        method: p.method,
        receivedAt: p.receivedAt,
        ownerId: p.invoice.cycle.ownerId,
        label: `${p.invoice.number ?? "invoice"} · ${p.invoice.cycle.organization.name}`,
      })),
    });
    // skipDuplicates: a concurrent run that got there first is not an error.
    if (lines.length) await db.earning.createMany({ data: lines, skipDuplicates: true });

    // A payment deleted after its commission was raised takes the unapproved commission with it.
    const live = new Set(payments.map((p) => `commission:${p.id}`));
    const orphans = (await db.earning.findMany({ where: { kind: "COMMISSION", status: "PENDING" }, select: { id: true, sourceKey: true } })).filter(
      (e) => !live.has(e.sourceKey),
    );
    if (orphans.length)
      await db.earning.updateMany({ where: { id: { in: orphans.map((o) => o.id) } }, data: { status: "VOID", voidReason: "The payment it was earned on was removed." } });
    return lines.length;
  }

  /** Everyone owed or paid, with this year's figures. Brings the ledger up to date first. */
  async register(actor: Actor, status?: string) {
    const db = this.admin(actor);
    const raised = await this.accrue(db);
    const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
    const [people, lines] = await Promise.all([
      db.user.findMany({ where: { organizationId: null }, orderBy: { name: "asc" }, select: { id: true, name: true, roles: true, ...RATES } }),
      db.earning.findMany({
        where: status && status in EARNING_STATUSES ? { status } : { status: { not: "VOID" } },
        orderBy: { earnedAt: "desc" },
        include: { user: { select: { name: true } } },
        take: 300,
      }),
    ]);
    const all = await db.earning.findMany({ where: { status: { in: ["PENDING", "APPROVED", "PAID"] } }, select: { userId: true, status: true, qty: true, rate: true, currency: true, paidAt: true } });
    const summary = people
      .map((p) => {
        const mine = all.filter((l) => l.userId === p.id);
        return {
          ...p,
          pending: totalsByCurrency(mine.filter((l) => l.status === "PENDING")),
          approved: totalsByCurrency(mine.filter((l) => l.status === "APPROVED")),
          paidYtd: totalsByCurrency(mine.filter((l) => l.status === "PAID" && l.paidAt && l.paidAt >= yearStart)),
          hasRates: p.auditDayRate > 0 || p.reviewFee > 0 || p.commissionPercent > 0,
          lines: mine.length,
        };
      })
      .filter((p) => p.hasRates || p.lines > 0);
    return {
      raised,
      summary,
      lines,
      totals: {
        pending: totalsByCurrency(all.filter((l) => l.status === "PENDING")),
        approved: totalsByCurrency(all.filter((l) => l.status === "APPROVED")),
        paidYtd: totalsByCurrency(all.filter((l) => l.status === "PAID" && l.paidAt && l.paidAt >= yearStart)),
      },
    };
  }

  /** One person's statement. Their own, or anyone's for an administrator. */
  async statement(actor: Actor, userId: string) {
    const admin = canEditSettings(actor.roles);
    if (!admin && userId !== actor.id) throw new ForbiddenException("You can only see your own statement.");
    const db = this.prisma.scoped(actor.bodyId);
    if (admin) await this.accrue(db);
    const [user, lines, body] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true, roles: true, organizationId: true, ...RATES } }),
      db.earning.findMany({ where: { userId }, orderBy: [{ earnedAt: "desc" }, { createdAt: "desc" }] }),
      this.settings.body(db),
    ]);
    if (user.organizationId) throw new BadRequestException("Payouts are for staff, not client users.");
    const by = (s: EarningStatus) => lines.filter((l) => l.status === s);
    return {
      user,
      lines,
      baseCurrency: body.baseCurrency,
      editable: admin,
      totals: { pending: totalsByCurrency(by("PENDING")), approved: totalsByCurrency(by("APPROVED")), paid: totalsByCurrency(by("PAID")) },
    };
  }

  async saveRates(actor: Actor, userId: string, f: Partial<Rates>) {
    const db = this.admin(actor);
    const data = { auditDayRate: money(f.auditDayRate ?? 0), reviewFee: money(f.reviewFee ?? 0), commissionPercent: money(f.commissionPercent ?? 0) };
    if (data.commissionPercent > 100) throw new BadRequestException("Commission is a percentage: 100 at most.");
    const user = await db.user.update({ where: { id: userId }, data, select: { name: true } });
    // Pay is personal: the trail records that it changed and who changed it, not the figures.
    await this.log(db, actor, "Pay rates changed", user.name);
  }

  /** An expense claim or a correction. Negative amounts are allowed only as adjustments. */
  async addLine(actor: Actor, userId: string, f: { kind: string; description: string; amount: number; currency?: string; earnedAt?: string }) {
    const db = this.admin(actor);
    if (!["EXPENSE", "ADJUSTMENT"].includes(f.kind)) throw new BadRequestException("Only expenses and adjustments are added by hand.");
    const description = cut(f.description);
    if (!description) throw new BadRequestException("Describe the line.");
    const amount = Number(f.amount);
    if (!Number.isFinite(amount) || amount === 0) throw new BadRequestException("Give an amount.");
    if (amount < 0 && f.kind === "EXPENSE") throw new BadRequestException("An expense is a positive amount. Use an adjustment to deduct.");
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, organizationId: true } });
    if (user.organizationId) throw new BadRequestException("Payouts are for staff, not client users.");
    const body = await this.settings.body(db);
    const currency = (cut(f.currency, 3) || body.baseCurrency).toUpperCase();
    await db.earning.create({
      data: {
        userId,
        kind: f.kind,
        sourceKey: `manual:${crypto.randomUUID()}`,
        description,
        qty: 1,
        rate: Math.round(amount * 100) / 100,
        currency,
        earnedAt: day(f.earnedAt, new Date()),
      },
    });
    await this.log(db, actor, f.kind === "EXPENSE" ? "Expense claim added" : "Payout adjustment added", `${user.name}: ${description}`);
  }

  /** Correct a raised line before it is approved: the day split, or the rate it was raised at. */
  async editLine(actor: Actor, id: string, f: { qty?: number; rate?: number; description?: string }) {
    const db = this.admin(actor);
    const line = await db.earning.findUniqueOrThrow({ where: { id } });
    if (line.status !== "PENDING") throw new BadRequestException("Only a pending line can be changed. Move it back to pending first.");
    const qty = f.qty === undefined ? line.qty : Number(f.qty);
    const rate = f.rate === undefined ? line.rate : Number(f.rate);
    if (!Number.isFinite(qty) || !Number.isFinite(rate)) throw new BadRequestException("Quantity and rate must be numbers.");
    await db.earning.update({ where: { id }, data: { qty, rate, description: cut(f.description) || line.description } });
  }

  /** Move lines along PENDING → APPROVED → PAID (or VOID). `ids` limits it; otherwise every line of the person in `from`. */
  async advance(actor: Actor, userId: string, f: { from: string; to: string; ids?: string[]; reference?: string; paidAt?: string; reason?: string }) {
    const db = this.admin(actor);
    const from = f.from as EarningStatus;
    const to = f.to as EarningStatus;
    if (!(from in NEXT_STATUS) || !NEXT_STATUS[from].includes(to)) throw new BadRequestException(`A ${from.toLowerCase()} line cannot be moved to ${String(to).toLowerCase()}.`);
    if (userId === actor.id && to === "APPROVED") throw new ForbiddenException("Your own payout lines need another administrator to approve them.");
    const reference = cut(f.reference, 120);
    if (to === "PAID" && !reference) throw new BadRequestException("Give the payment reference: the bank transfer or cheque number.");
    const reason = cut(f.reason);
    if (to === "VOID" && !reason) throw new BadRequestException("Say why the line is void.");
    const where = { userId, status: from, ...(f.ids?.length ? { id: { in: f.ids } } : {}) };
    const n = await db.earning.updateMany({
      where,
      data: {
        status: to,
        ...(to === "APPROVED" ? { approvedAt: new Date() } : {}),
        ...(to === "PENDING" ? { approvedAt: null } : {}),
        ...(to === "PAID" ? { paidAt: day(f.paidAt, new Date()), paidReference: reference } : {}),
        ...(to === "VOID" ? { voidReason: reason } : {}),
      },
    });
    if (!n.count) throw new BadRequestException("Nothing to move: the lines have changed. Refresh and try again.");
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
    await this.log(db, actor, `Payout lines ${EARNING_STATUSES[to].toLowerCase()}`, `${user.name}: ${n.count} line(s)${reference ? `, ref ${reference}` : ""}${reason ? `. ${reason}` : ""}`);
    return { moved: n.count };
  }
}
