import { Injectable } from "@nestjs/common";
import { unreadCount, type Entry } from "@iinone/core/activity";
import { AUDIT_TYPES, FINDING_TYPES, REVIEW_TYPES, SCHEME_NAMES, STATES, type State } from "@iinone/core/domain";
import { isClient } from "@iinone/core/portal";
import { DESTINATIONS, rank, type Hit } from "@iinone/core/search";
import { impartialityBlock } from "@iinone/core/workflow";
import { nextDue } from "@iinone/core/schedule";
import { DAY_MS, todayIn } from "@iinone/core/timezone";
import { dueIn, triage, within, type Diaried, type Task, type WorkCycle } from "@iinone/core/worklist";
import type { Actor } from "../auth/auth.guard.js";
import { InvoicesService } from "../invoices/invoices.service.js";
import { PrismaService, type ScopedPrisma } from "../prisma/prisma.service.js";

/**
 * The cross-cutting screens: the work board, the registers, the activity feed
 * and search. Everything here reduces rows to the plain shapes the pure halves
 * in @iinone/core reason about; nothing here decides anything.
 */

/**
 * Cycles still capable of moving. Only WITHDRAWN and REFUSED are dead ends —
 * CERTIFIED very much is not: surveillance and recertification run from it.
 */
const LIVE_STATES = Object.keys(STATES).filter((s) => !["WITHDRAWN", "REFUSED"].includes(s));

const FEED_LIMIT = 200;
const TAKE = 25;

/** Staff see the whole log; a client only their own organisation's rows. */
const scope = (actor: Actor) =>
  isClient(actor.roles)
    ? actor.organizationId
      ? {
          OR: [
            { organizationId: actor.organizationId },
            { cycle: { organizationId: actor.organizationId } },
          ],
          // Appeal and complaint history stays out of a client's feed: it holds
          // internal notes, and a third party's complaint about them is
          // confidential until it is referred (ISO 17021-1 §9.8.5). Clients
          // follow their own cases on the portal's cases page.
          caseId: null,
        }
      : // A client account with no organisation attached sees nothing, which is
        // the safe reading of a half-configured user.
        { id: "" }
    : {};

export type PendingReview = {
  cycleId: string;
  reference: string;
  clientName: string;
  state: string;
  type: keyof typeof REVIEW_TYPES;
  typeLabel: string;
  waitingDays: number;
  /** Null when this actor may take it, otherwise why they may not. */
  blockedFor: string | null;
};

const REVIEW_FOR_STATE: Partial<Record<State, keyof typeof REVIEW_TYPES>> = {
  APPLICATION_REVIEW: "APPLICATION",
  TECHNICAL_REVIEW: "TECHNICAL",
  DECISION: "DECISION",
};

@Injectable()
export class WorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invoices: InvoicesService,
  ) {}

  private db(actor: Actor) {
    return this.prisma.scoped(actor.bodyId);
  }

  /** `today` is the office's calendar date; with it, certified cycles carry their next programme date. */
  async openCycles(db: ScopedPrisma, today?: Date): Promise<WorkCycle[]> {
  const rows = await db.certificationCycle.findMany({
    where: { state: { in: LIVE_STATES } },
    include: {
      organization: { select: { name: true } },
      forms: { select: { templateKey: true, scope: true, submittedAt: true } },
      aprs: { select: { status: true } },
      proposals: { select: { status: true } },
      auditEvents: {
        select: {
          id: true,
          type: true,
          status: true,
          actualEnd: true,
          team: { select: { userId: true, role: true } },
          findings: { select: { type: true, status: true, closedAt: true } },
        },
      },
      reviews: { select: { type: true, outcome: true, reviewerId: true, auditEventId: true, createdAt: true } },
      risks: { select: { status: true } },
      certificate: { select: { status: true, expiryDate: true } },
    },
  });

  return rows.map((c) => ({
    id: c.id,
    reference: c.reference,
    clientName: c.organization.name,
    updatedAt: c.updatedAt,
    state: c.state,
    forms: c.forms,
    aprs: c.aprs,
    proposals: c.proposals,
    auditEvents: c.auditEvents,
    reviews: c.reviews,
    risks: c.risks,
    certificate: c.certificate,
    due: today && c.decisionDate ? nextDue(c, today) : null,
  }));
  }

  /**
   * Work that never moves `state`: an unapproved APR, an invoice past due, an
   * unconfirmed appointment, a finding whose evidence waits to be checked.
   */
  /** `today` is the office's calendar date: every due date here is a calendar date. */
  async tasks(db: ScopedPrisma, today: Date, bodyZone: string): Promise<Task[]> {
  const [aprs, findings, appointments, proposals, leads, invoices] = await Promise.all([
    db.apr.findMany({
      where: { status: "DRAFT" },
      include: { cycle: { include: { organization: { select: { name: true } } } } },
    }),
    db.finding.findMany({
      where: { status: { in: ["OPEN", "RESPONDED"] } },
      include: {
        auditEvent: {
          include: { cycle: { include: { organization: { select: { name: true } } } } },
        },
      },
    }),
    db.appointment.findMany({
      where: { status: "REQUESTED" },
      include: { organization: { select: { name: true } } },
    }),
    db.proposal.findMany({
      where: { status: "SENT" },
      include: { cycle: { include: { organization: { select: { name: true } } } } },
    }),
    db.certificationCycle.findMany({
      where: { state: "LEAD", nextActionAt: { not: null } },
      include: { organization: { select: { name: true } } },
    }),
    this.invoices.rows(db, { status: "ISSUED", kind: "INVOICE" }),
  ]);

  const out: Task[] = [];
  const push = (t: Omit<Task, "dueIn">) => out.push({ ...t, dueIn: dueIn(t.due, today) });

  for (const a of aprs)
    push({
      id: `apr-${a.id}`,
      kind: "APR",
      title: `Approve the audit programme for ${a.cycle.organization.name}`,
      detail: `${a.cycle.reference} · version ${a.version} is still a draft`,
      href: `/cycles/${a.cycleId}/apr`,
      roles: ["SCHEME_MANAGER"],
      due: null,
    });

  for (const f of findings) {
    // A responded finding is waiting on the certification body to verify the
    // evidence; an open one is waiting on the client. Only the first is ours.
    const mine = f.status === "RESPONDED";
    push({
      id: `finding-${f.id}`,
      kind: "FINDING",
      title: mine
        ? `Verify evidence on ${f.reference}`
        : `${FINDING_TYPES[f.type as keyof typeof FINDING_TYPES] ?? f.type} open on ${f.reference}`,
      detail: `${f.auditEvent.cycle.organization.name} · clause ${f.clause}`,
      href: `/cycles/${f.auditEvent.cycleId}/audits`,
      roles: mine ? ["AUDITOR", "SCHEME_MANAGER"] : ["AUDITOR", "ADMIN"],
      due: f.dueDate,
    });
  }

  for (const a of appointments)
    push({
      id: `appt-${a.id}`,
      kind: "APPOINTMENT",
      title: `Confirm ${a.title || "an appointment"}`,
      detail: `${a.organization?.name ?? (a.contactName || "New enquiry")} · requested`,
      href: "/appointments",
      roles: ["ADMIN", "SALES"],
      // The office's date of the meeting, so it counts as due today all day.
      due: todayIn(bodyZone, a.start),
    });

  for (const p of proposals)
    push({
      id: `proposal-${p.id}`,
      kind: "PROPOSAL",
      title: `Chase the proposal to ${p.cycle.organization.name}`,
      detail: `${p.cycle.reference} · sent, no decision recorded`,
      href: `/cycles/${p.cycleId}/proposal`,
      roles: ["SALES"],
      due: p.validUntil,
    });

  for (const l of leads)
    push({
      id: `lead-${l.id}`,
      kind: "LEAD",
      title: l.nextAction || `Follow up ${l.organization.name}`,
      detail: `${l.reference} · lead`,
      href: "/pipeline",
      roles: ["SALES"],
      due: l.nextActionAt,
    });

  for (const r of invoices)
    if (r.totals.balance > 0.005)
      push({
        id: `invoice-${r.invoice.id}`,
        kind: "INVOICE",
        title: `${r.invoice.number ?? "Invoice"} to ${r.invoice.cycle.organization.name}`,
        detail:
          r.status === "OVERDUE"
            ? `${r.daysLate} days past due`
            : r.status === "PART_PAID"
              ? "Part paid"
              : "Awaiting payment",
        href: `/cycles/${r.invoice.cycleId}/invoices/${r.invoice.id}`,
        roles: ["ADMIN"],
        due: r.invoice.dueDate,
      });

  return out;
  }

  /** Appointments and audit visits inside the next week, on one strip. */
  async thisWeek(db: ScopedPrisma, actor: Actor, now = new Date()): Promise<Diaried[]> {
  const horizon = new Date(now.getTime() + 8 * 86_400_000);
  // Audit days are calendar dates (UTC midnight): an audit starting today is
  // today's, whatever the hour. Compare them with the office's date, not the instant.
  const today = todayIn(actor.bodyZone, now);

  const [appointments, audits] = await Promise.all([
    db.appointment.findMany({
      where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: now, lte: horizon } },
      include: { organization: { select: { name: true } } },
    }),
    db.auditEvent.findMany({
      where: { plannedStart: { gte: today, lte: new Date(today.getTime() + 7 * DAY_MS) }, status: { not: "COMPLETE" } },
      include: {
        cycle: { include: { organization: { select: { name: true } } } },
        team: { select: { userId: true } },
      },
    }),
  ]);

  const rows: Diaried[] = [
    ...appointments.map((a) => ({
      id: `appt-${a.id}`,
      kind: "APPOINTMENT" as const,
      title: a.title || "Appointment",
      detail: a.organization?.name ?? (a.contactName || ""),
      href: "/appointments",
      at: a.start,
    })),
    ...audits.map((a) => ({
      id: `audit-${a.id}`,
      kind: "AUDIT" as const,
      title: `${AUDIT_TYPES[a.type as keyof typeof AUDIT_TYPES] ?? a.type} audit`,
      detail:
        a.cycle.organization.name +
        (a.team.some((t) => t.userId === actor.id) ? " · you are on the team" : ""),
      href: `/cycles/${a.cycleId}/audits`,
      at: a.plannedStart!,
    })),
  ];

  // Appointments are windowed by instant, audits by date; `within` would drop today's audit.
  return [...within(rows.filter((r) => r.kind === "APPOINTMENT"), now, 7), ...rows.filter((r) => r.kind === "AUDIT")].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
  }

  /** Reviews the workflow waits on, with this actor's eligibility already decided. */
  async pendingReviews(db: ScopedPrisma, actor: Actor, now = new Date()): Promise<PendingReview[]> {
  const cycles = await this.openCycles(db);

  return cycles
    .flatMap((cycle) => {
      const type = REVIEW_FOR_STATE[cycle.state as State];
      if (!type) return [];
      // Already signed off — the cycle is waiting on a transition, not a review.
      if (cycle.reviews.some((r) => r.type === type && r.outcome === "APPROVED")) return [];

      const ctx = { cycle, actor };
      const blockedFor =
        type === "TECHNICAL"
          ? impartialityBlock(ctx, "TECHNICAL")
          : type === "DECISION"
            ? impartialityBlock(ctx, "DECISION")
            : null;

      return [
        {
          cycleId: cycle.id,
          reference: cycle.reference,
          clientName: cycle.clientName,
          state: cycle.state,
          type,
          typeLabel: REVIEW_TYPES[type],
          waitingDays: Math.max(
            0,
            Math.floor((now.getTime() - cycle.updatedAt.getTime()) / 86_400_000),
          ),
          blockedFor,
        },
      ];
    })
    .sort((a, b) => b.waitingDays - a.waitingDays);
  }

  /** Everything `/work` renders, in one round trip. */
  async board(actor: Actor) {
    const db = this.db(actor);
    const now = new Date();
    const today = todayIn(actor.bodyZone, now);
    const [cycles, taskList, week] = await Promise.all([this.openCycles(db, today), this.tasks(db, today, actor.bodyZone), this.thisWeek(db, actor, now)]);
    return { ...triage(cycles, actor, now), tasks: taskList, week };
  }

  register(actor: Actor) {
    return this.db(actor).certificationCycle.findMany({
      orderBy: { createdAt: "desc" },
      include: { organization: true, certificate: true, owner: true, auditEvents: { include: { findings: true } } },
    });
  }

  audits(actor: Actor) {
    return this.db(actor).auditEvent.findMany({
      orderBy: [{ plannedStart: "asc" }, { createdAt: "asc" }],
      include: {
        cycle: { select: { id: true, reference: true, organization: { select: { name: true } } } },
        team: { include: { user: { select: { name: true } } } },
        findings: { select: { type: true, status: true } },
      },
    });
  }

  findings(actor: Actor) {
    return this.db(actor).finding.findMany({
      where: { status: { not: "CLOSED" } },
      orderBy: [{ type: "asc" }, { dueDate: "asc" }],
      include: { auditEvent: { include: { cycle: { include: { organization: true } } } } },
    });
  }

  async reviews(actor: Actor) {
    const db = this.db(actor);
    const [queue, recent] = await Promise.all([
      this.pendingReviews(db, actor),
      db.review.findMany({
        orderBy: { createdAt: "desc" },
        take: 20,
        include: {
          reviewer: { select: { name: true } },
          cycle: { select: { id: true, reference: true, organization: { select: { name: true } } } },
        },
      }),
    ]);
    return { queue, recent };
  }

  schedule(actor: Actor) {
    return this.db(actor).certificationCycle.findMany({
      where: { decisionDate: { not: null } },
      include: { organization: true, auditEvents: true, certificate: true },
      orderBy: { decisionDate: "asc" },
    });
  }

  async feed(actor: Actor, limit = FEED_LIMIT): Promise<Entry[]> {
    const db = this.db(actor);
  const rows = await db.auditLog.findMany({
    where: scope(actor),
    orderBy: { at: "desc" },
    take: limit,
    include: {
      actor: { select: { name: true } },
      cycle: {
        select: { reference: true, organization: { select: { name: true } } },
      },
      organization: { select: { name: true } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    // The log stores state codes; the feed is read by people.
    fromState: STATES[r.fromState as State] ?? r.fromState,
    toState: STATES[r.toState as State] ?? r.toState,
    detail: r.detail,
    actorId: r.actorId,
    actorName: r.actor?.name ?? null,
    cycleId: r.cycleId,
    cycleReference: r.cycle?.reference ?? null,
    clientName: r.cycle?.organization.name ?? r.organization?.name ?? null,
  }));
  }

  /** The nav badge: counts rather than lists, so the spine costs one query. */
  async unread(actor: Actor): Promise<number> {
    const db = this.db(actor);
  const rows = await db.auditLog.findMany({
    where: {
      ...scope(actor),
      actorId: { not: actor.id },
      ...(actor.activitySeenAt ? { at: { gt: actor.activitySeenAt } } : {}),
    },
    select: { id: true, at: true, actorId: true },
    take: 100,
  });

  // The where clause has already done the work; running it through the pure
  // predicate anyway keeps one definition of "unread" in the codebase.
  return unreadCount(
    rows.map((r) => ({ ...r, action: "", fromState: "", toState: "", detail: "", actorName: null, cycleId: null, cycleReference: null, clientName: null })),
    actor.activitySeenAt,
    actor.id,
  );
  }

  async markSeen(actor: Actor) {
    await this.db(actor).user.update({ where: { id: actor.id }, data: { activitySeenAt: new Date() } });
  }

  /**
   * Candidates fetched broadly and ranked in memory by one tested function.
   * A body's register is thousands of rows, not millions.
   */
  async search(actor: Actor, query: string): Promise<Hit[]> {
    const db = this.db(actor);
  const q = query.trim();
  if (q.length < 2) return [];

  const like = { contains: q, mode: "insensitive" as const };

  const [clients, cycles, invoices, findings, certificates, people] = await Promise.all([
    db.organization.findMany({
      where: { OR: [{ name: like }, { sector: like }, { contactName: like }] },
      take: TAKE,
      select: { id: true, name: true, country: true, sector: true },
    }),
    db.certificationCycle.findMany({
      where: { OR: [{ reference: like }, { organization: { name: like } }] },
      take: TAKE,
      select: {
        id: true,
        reference: true,
        state: true,
        schemes: true,
        organization: { select: { name: true } },
      },
    }),
    db.invoice.findMany({
      where: { OR: [{ number: like }, { title: like }] },
      take: TAKE,
      select: {
        id: true,
        number: true,
        title: true,
        cycleId: true,
        cycle: { select: { organization: { select: { name: true } } } },
      },
    }),
    db.finding.findMany({
      where: { OR: [{ reference: like }, { clause: like }, { description: like }] },
      take: TAKE,
      select: {
        id: true,
        reference: true,
        clause: true,
        type: true,
        auditEvent: {
          select: {
            cycleId: true,
            cycle: { select: { organization: { select: { name: true } } } },
          },
        },
      },
    }),
    db.certificate.findMany({
      where: { number: like },
      take: TAKE,
      select: { id: true, number: true, cycleId: true, status: true },
    }),
    db.user.findMany({
      where: { OR: [{ name: like }, { email: like }] },
      take: TAKE,
      select: { id: true, name: true, email: true },
    }),
  ]);

  const hits: Hit[] = [
    ...DESTINATIONS,

    ...clients.map((c) => ({
      id: `client-${c.id}`,
      kind: "CLIENT" as const,
      title: c.name,
      detail: [c.sector, c.country].filter(Boolean).join(" · ") || "Client",
      href: `/clients/${c.id}`,
      keywords: c.sector,
    })),

    ...cycles.map((c) => {
      const schemes: { scheme: string }[] = JSON.parse(c.schemes || "[]");
      return {
        id: `cycle-${c.id}`,
        kind: "CYCLE" as const,
        title: c.reference,
        detail: `${c.organization.name} · ${STATES[c.state as State] ?? c.state}`,
        href: `/cycles/${c.id}`,
        keywords: [
          c.organization.name,
          ...schemes.map((s) => SCHEME_NAMES[s.scheme] ?? s.scheme),
        ].join(" "),
      };
    }),

    ...invoices.map((i) => ({
      id: `invoice-${i.id}`,
      kind: "INVOICE" as const,
      title: i.number ?? "Draft invoice",
      detail: `${i.cycle.organization.name}${i.title ? ` · ${i.title}` : ""}`,
      href: `/cycles/${i.cycleId}/invoices/${i.id}`,
      keywords: i.title,
    })),

    ...findings.map((f) => ({
      id: `finding-${f.id}`,
      kind: "FINDING" as const,
      title: f.reference,
      detail: `${f.auditEvent.cycle.organization.name} · clause ${f.clause}`,
      href: `/cycles/${f.auditEvent.cycleId}/audits`,
      keywords: f.clause,
    })),

    ...certificates.map((c) => ({
      id: `cert-${c.id}`,
      kind: "CERTIFICATE" as const,
      title: c.number,
      detail: `Certificate · ${c.status}`,
      href: `/cycles/${c.cycleId}/certificate`,
      keywords: "",
    })),

    ...people.map((p) => ({
      id: `person-${p.id}`,
      kind: "PERSON" as const,
      title: p.name,
      detail: p.email,
      href: `/settings/people/${p.id}`,
      keywords: p.email,
    })),
  ];

  return rank(hits, q);
  }
}
