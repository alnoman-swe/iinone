import { prisma } from "./db.ts";
import { AUDIT_TYPES, FINDING_TYPES, REVIEW_TYPES, STATES, type State } from "@iinone/core/domain";
import { invoiceRows } from "./invoicing-server.ts";
import { impartialityBlock, type Actor } from "./workflow.ts";
import { dueIn, triage, within, type Diaried, type Task, type WorkCycle } from "./worklist.ts";

/**
 * The I/O half of the work list. Everything here reduces database rows to the
 * plain shapes `worklist.ts` reasons about; nothing here decides anything.
 */

/**
 * Cycles still capable of moving. Only WITHDRAWN and REFUSED are dead ends —
 * CERTIFIED very much is not, since surveillance and recertification are
 * offered from it, and a certificate nobody surveils is exactly the thing a
 * work list exists to catch.
 */
const LIVE_STATES = Object.keys(STATES).filter((s) => !["WITHDRAWN", "REFUSED"].includes(s));

export async function openCycles(): Promise<WorkCycle[]> {
  const rows = await prisma.certificationCycle.findMany({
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
          team: { select: { userId: true, role: true } },
          findings: { select: { type: true, status: true } },
        },
      },
      reviews: { select: { type: true, outcome: true, reviewerId: true, auditEventId: true } },
      risks: { select: { status: true } },
      certificate: { select: { status: true } },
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
  }));
}

/**
 * Work that never moves `state`: an unapproved APR, an invoice past its due
 * date, an appointment nobody has confirmed, a finding whose evidence is
 * waiting to be checked. Each carries the roles it belongs to, and
 * `forRoles()` does the filtering.
 */
export async function tasks(now = new Date()): Promise<Task[]> {
  const [aprs, findings, appointments, proposals, leads, invoices] = await Promise.all([
    prisma.apr.findMany({
      where: { status: "DRAFT" },
      include: { cycle: { include: { organization: { select: { name: true } } } } },
    }),
    prisma.finding.findMany({
      where: { status: { in: ["OPEN", "RESPONDED"] } },
      include: {
        auditEvent: {
          include: { cycle: { include: { organization: { select: { name: true } } } } },
        },
      },
    }),
    prisma.appointment.findMany({
      where: { status: "REQUESTED" },
      include: { organization: { select: { name: true } } },
    }),
    prisma.proposal.findMany({
      where: { status: "SENT" },
      include: { cycle: { include: { organization: { select: { name: true } } } } },
    }),
    prisma.certificationCycle.findMany({
      where: { state: "LEAD", nextActionAt: { not: null } },
      include: { organization: { select: { name: true } } },
    }),
    invoiceRows({ status: "ISSUED", kind: "INVOICE" }),
  ]);

  const out: Task[] = [];
  const push = (t: Omit<Task, "dueIn">) => out.push({ ...t, dueIn: dueIn(t.due, now) });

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
      due: a.start,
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
export async function thisWeek(actor: Actor, now = new Date()): Promise<Diaried[]> {
  const horizon = new Date(now.getTime() + 8 * 86_400_000);

  const [appointments, audits] = await Promise.all([
    prisma.appointment.findMany({
      where: { status: { in: ["REQUESTED", "CONFIRMED"] }, start: { gte: now, lte: horizon } },
      include: { organization: { select: { name: true } } },
    }),
    prisma.auditEvent.findMany({
      where: { plannedStart: { gte: now, lte: horizon }, status: { not: "COMPLETE" } },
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

  return within(rows, now, 7);
}

/**
 * A review the workflow is waiting on, with this actor's eligibility already
 * decided. Telling a reviewer in advance that they audited the file is the
 * whole point — finding out at the moment of refusal is too late.
 */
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

export async function pendingReviews(actor: Actor, now = new Date()): Promise<PendingReview[]> {
  const cycles = await openCycles();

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
export async function workBoard(actor: Actor, now = new Date()) {
  const [cycles, taskList, week] = await Promise.all([
    openCycles(),
    tasks(now),
    thisWeek(actor, now),
  ]);
  return { ...triage(cycles, actor, now), tasks: taskList, week };
}
