import { prisma } from "./db.ts";
import { computeFees } from "./manday/fees.ts";
import { daysOverdue, draftsFromSchedule, statusOf, totals } from "./invoice.ts";

/**
 * The I/O half of invoice generation, kept out of the "use server" module so it
 * can be called from two places with different authorisation:
 *
 *  - the staff button, which is gated on ADMIN or SALES
 *  - accepting a proposal, which a CLIENT may do in the portal
 *
 * A client accepting a proposal must still cause the invoices to exist, so the
 * authorisation belongs on the callers rather than in here. Same split as
 * `portal.ts` / `portal-server.ts`.
 */
export async function generateFromAcceptedProposal(cycleId: string) {
  const [proposal, existing, cycle] = await Promise.all([
    prisma.proposal.findFirst({
      where: { cycleId, status: "ACCEPTED" },
      orderBy: { version: "desc" },
      include: { apr: true },
    }),
    prisma.invoice.findMany({
      where: { cycleId },
      select: { scheduleYear: true, scheduleStage: true, proposalId: true },
    }),
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      include: { organization: true },
    }),
  ]);

  if (!proposal) return { error: "No accepted proposal on this cycle to invoice against." as const };

  const fees = computeFees(JSON.parse(proposal.apr.derivation), JSON.parse(proposal.apr.feeInput));

  // Idempotent on (proposal, year, stage): re-accepting a proposal, or pressing
  // the button twice, must not raise the same charge again.
  const seen = new Set(
    existing
      .filter((e) => e.proposalId === proposal.id)
      .map((e) => `${e.scheduleYear}:${e.scheduleStage}`),
  );

  const drafts = draftsFromSchedule(fees).filter(
    (d) => !seen.has(`${d.scheduleYear}:${d.scheduleStage}`),
  );
  if (!drafts.length) return { ok: true as const, created: 0, version: proposal.version };

  const base = cycle.organization.baseCurrency || fees.currency;

  await prisma.$transaction(
    drafts.map((d) =>
      prisma.invoice.create({
        data: {
          cycleId,
          proposalId: proposal.id,
          title: d.title,
          currency: d.currency,
          fxBase: base,
          fxRate: 1,
          scheduleYear: d.scheduleYear,
          scheduleStage: d.scheduleStage,
          lines: { create: d.lines },
        },
      }),
    ),
  );

  return { ok: true as const, created: drafts.length, version: proposal.version };
}

/**
 * The decorated shape every invoice screen renders. Totals and status are
 * computed here once, so the cycle tab, the register and the document can
 * never show three different answers for the same row.
 */
export async function invoiceRows(where: Parameters<typeof prisma.invoice.findMany>[0] extends undefined ? never : NonNullable<Parameters<typeof prisma.invoice.findMany>[0]>["where"] = {}) {
  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    include: {
      lines: { orderBy: { order: "asc" } },
      payments: { orderBy: { receivedAt: "asc" } },
      cycle: { include: { organization: true } },
    },
  });

  const now = new Date();
  return invoices.map((invoice) => {
    const t = totals(invoice.lines, invoice.payments, invoice.fxRate);
    return {
      invoice,
      totals: t,
      status: statusOf(invoice, t, now),
      daysLate: daysOverdue(invoice.dueDate, now),
    };
  });
}

export type InvoiceRow = Awaited<ReturnType<typeof invoiceRows>>[number];
