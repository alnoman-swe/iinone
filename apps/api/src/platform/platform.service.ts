import { BadRequestException, Injectable } from "@nestjs/common";
import type { Response } from "express";
import { bucket, isSuperAdmin } from "@iinone/core/platform";
import { AuthService } from "../auth/auth.service.js";
import type { Actor } from "../auth/auth.guard.js";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * The platform console: every certification body at once.
 *
 * This is the one service that reads across tenants, so it uses the unscoped
 * client on purpose and is reachable only through @PlatformOnly routes. Every
 * change it makes to a body is written into that body's own audit trail, so a
 * tenant can always see what the operator did to them.
 */

const DAY = 86_400_000;

const monthsAgo = (n: number, now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1));

const search = (q?: string) => q?.trim() || undefined;

/** Sums money per currency. Bodies bill in their own currencies and there is no platform FX table. */
function byCurrency(rows: { amount: number; invoice: { currency: string } }[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.invoice.currency, (m.get(r.invoice.currency) ?? 0) + r.amount);
  return [...m].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount);
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  // ponytail: series are bucketed in JS from raw timestamps. Fine to a few
  // hundred thousand rows; move to date_trunc GROUP BY when the logs outgrow it.
  async overview() {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * DAY);
    const since12m = monthsAgo(11, now);
    const db = this.prisma;

    const [bodies, suspended, staff, clients, orgs, cycles, activeCerts, states, logs, newCycles, payments, active, recent, newBodies] =
      await Promise.all([
        db.certificationBody.count(),
        db.certificationBody.count({ where: { suspendedAt: { not: null } } }),
        db.user.count({ where: { NOT: { roles: { contains: "CLIENT" } } } }),
        db.user.count({ where: { roles: { contains: "CLIENT" } } }),
        db.organization.count(),
        db.certificationCycle.count(),
        db.certificate.count({ where: { status: "ACTIVE" } }),
        db.certificationCycle.groupBy({ by: ["state"], _count: { _all: true } }),
        db.auditLog.findMany({ where: { at: { gte: since30 } }, select: { at: true, bodyId: true } }),
        db.certificationCycle.findMany({ where: { createdAt: { gte: since12m } }, select: { createdAt: true } }),
        db.payment.findMany({
          where: { receivedAt: { gte: since12m } },
          select: { amount: true, receivedAt: true, invoice: { select: { currency: true } } },
        }),
        db.session.findMany({ where: { createdAt: { gte: since30 } }, distinct: ["userId"], select: { userId: true } }),
        db.certificationBody.findMany({
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { id: true, tradingName: true, slug: true, country: true, createdAt: true, suspendedAt: true },
        }),
        db.certificationBody.findMany({ where: { createdAt: { gte: since12m } }, select: { createdAt: true } }),
      ]);

    const revenue = byCurrency(payments);
    // The chart plots one currency honestly rather than adding dollars to taka.
    const lead = revenue[0]?.currency ?? "USD";

    const perBody = new Map<string, number>();
    for (const l of logs) perBody.set(l.bodyId, (perBody.get(l.bodyId) ?? 0) + 1);
    const busiest = [...perBody].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const names = await db.certificationBody.findMany({
      where: { id: { in: busiest.map(([id]) => id) } },
      select: { id: true, tradingName: true, slug: true },
    });

    return {
      totals: { bodies, suspended, staff, clients, orgs, cycles, activeCerts, activeUsers: active.length },
      activity: bucket(logs.map((l) => ({ at: l.at })), "day", 30, now),
      cyclesByMonth: bucket(newCycles.map((c) => ({ at: c.createdAt })), "month", 12, now),
      bodiesByMonth: bucket(newBodies.map((b) => ({ at: b.createdAt })), "month", 12, now),
      revenue,
      revenueCurrency: lead,
      revenueByMonth: bucket(
        payments.filter((p) => p.invoice.currency === lead).map((p) => ({ at: p.receivedAt, value: p.amount })),
        "month",
        12,
        now,
      ),
      states: states.map((s) => ({ state: s.state, count: s._count._all })).sort((a, b) => b.count - a.count),
      busiest: busiest.map(([id, events]) => ({ ...names.find((n) => n.id === id)!, events })),
      recent,
    };
  }

  async bodies(q?: string) {
    const term = search(q);
    const since = new Date(Date.now() - 14 * DAY);
    const [rows, last, logs] = await Promise.all([
      this.prisma.certificationBody.findMany({
        where: term
          ? {
              OR: ["tradingName", "legalName", "slug", "email", "country"].map((k) => ({
                [k]: { contains: term, mode: "insensitive" as const },
              })),
            }
          : {},
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          slug: true,
          tradingName: true,
          legalName: true,
          country: true,
          baseCurrency: true,
          createdAt: true,
          suspendedAt: true,
          _count: { select: { users: true, organizations: true, cycles: true, certificates: true } },
        },
      }),
      this.prisma.auditLog.groupBy({ by: ["bodyId"], _max: { at: true } }),
      this.prisma.auditLog.findMany({ where: { at: { gte: since } }, select: { at: true, bodyId: true } }),
    ]);
    return rows.map((b) => ({
      ...b,
      lastActive: last.find((l) => l.bodyId === b.id)?._max.at ?? null,
      spark: bucket(
        logs.filter((l) => l.bodyId === b.id).map((l) => ({ at: l.at })),
        "day",
        14,
      ).map((x) => x.value),
    }));
  }

  async body(id: string) {
    const now = new Date();
    const db = this.prisma;
    const [body, users, logs, activity, states, payments, invoices] = await Promise.all([
      db.certificationBody.findUniqueOrThrow({
        where: { id },
        include: {
          _count: {
            select: { users: true, organizations: true, cycles: true, certificates: true, invoices: true, appointments: true },
          },
        },
      }),
      db.user.findMany({
        where: { bodyId: id },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          roles: true,
          passwordHash: true,
          sessions: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        },
      }),
      db.auditLog.findMany({
        where: { bodyId: id },
        orderBy: { at: "desc" },
        take: 25,
        select: { id: true, action: true, detail: true, at: true, actor: { select: { name: true } } },
      }),
      db.auditLog.findMany({ where: { bodyId: id, at: { gte: new Date(now.getTime() - 90 * DAY) } }, select: { at: true } }),
      db.certificationCycle.groupBy({ by: ["state"], where: { bodyId: id }, _count: { _all: true } }),
      db.payment.findMany({
        where: { invoice: { bodyId: id } },
        select: { amount: true, invoice: { select: { currency: true } } },
      }),
      db.invoice.count({ where: { bodyId: id, status: { in: ["ISSUED", "PART_PAID"] } } }),
    ]);

    return {
      body,
      // The hash itself never leaves; only whether one has been set.
      users: users.map(({ passwordHash, sessions, ...u }) => ({
        ...u,
        invited: !passwordHash,
        lastSeen: sessions[0]?.createdAt ?? null,
        superAdmin: isSuperAdmin(u.email, process.env.SUPER_ADMIN_EMAILS),
      })),
      logs,
      activity: bucket(activity.map((a) => ({ at: a.at })), "day", 90, now),
      states: states.map((s) => ({ state: s.state, count: s._count._all })).sort((a, b) => b.count - a.count),
      collected: byCurrency(payments),
      openInvoices: invoices,
    };
  }

  users(q?: string) {
    const term = search(q);
    return this.prisma.user.findMany({
      where: term
        ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
              { body: { tradingName: { contains: term, mode: "insensitive" } } },
            ],
          }
        : {},
      orderBy: { name: "asc" },
      take: 60,
      select: {
        id: true,
        name: true,
        email: true,
        roles: true,
        body: { select: { id: true, tradingName: true, slug: true, suspendedAt: true } },
        sessions: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    });
  }

  /** What the operator did, in the tenant's own trail. No actorId: the operator is not one of their people. */
  private log(bodyId: string, op: Actor, action: string, detail = "") {
    return this.prisma.auditLog.create({
      data: { bodyId, action: `Platform: ${action}`, detail: [detail, `by ${op.email}`].filter(Boolean).join(" — ") },
    });
  }

  async suspend(id: string, reason: string, op: Actor) {
    if (!reason.trim()) throw new BadRequestException("Say why the account is being suspended.");
    await this.prisma.$transaction([
      this.prisma.certificationBody.update({ where: { id }, data: { suspendedAt: new Date(), suspendReason: reason.trim() } }),
      // Everyone out now, not when their cookie happens to expire.
      this.prisma.session.deleteMany({ where: { user: { bodyId: id } } }),
    ]);
    await this.log(id, op, "account suspended", reason.trim());
  }

  async reactivate(id: string, op: Actor) {
    await this.prisma.certificationBody.update({ where: { id }, data: { suspendedAt: null, suspendReason: "" } });
    await this.log(id, op, "account reactivated");
  }

  async resetLink(userId: string, op: Actor) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const url = await this.auth.sendAuthLink(u.id, "RESET");
    await this.log(u.bodyId, op, "password reset sent", u.email);
    return { url };
  }

  async signOut(userId: string, op: Actor) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { count } = await this.prisma.session.deleteMany({ where: { userId } });
    await this.log(u.bodyId, op, "signed out of every device", u.email);
    return { count };
  }

  /** Support: become this person. The operator's own session is replaced, so signing out ends it. */
  async impersonate(userId: string, op: Actor, res: Response) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { body: { select: { suspendedAt: true } } },
    });
    if (isSuperAdmin(u.email, process.env.SUPER_ADMIN_EMAILS))
      throw new BadRequestException("Operators cannot sign in as another operator.");
    if (u.body.suspendedAt) throw new BadRequestException("This account is suspended. Reactivate it first.");
    await this.log(u.bodyId, op, "support signed in as", u.email);
    await this.auth.startSession(res, u.id);
    return { home: u.roles.includes("CLIENT") ? "/portal" : "/work" };
  }
}
