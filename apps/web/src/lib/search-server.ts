import { prisma } from "./db.ts";
import { SCHEME_NAMES, STATES, type State } from "./domain.ts";
import { DESTINATIONS, rank, type Hit } from "./search.ts";

/**
 * The I/O half of the command palette.
 *
 * Candidates are fetched broadly and ranked in memory rather than ranked by the
 * database. A certification body's register is thousands of rows, not millions,
 * and one ranking function that is unit-tested beats a `LIKE` clause whose
 * ordering nobody can explain. Swap this for a real index the day the register
 * outgrows it; the pure half will not need to change.
 */

const TAKE = 25;

export async function search(query: string): Promise<Hit[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  // SQLite has no case-insensitive `mode`, and `contains` on it is already
  // case-insensitive for ASCII, so this is the portable spelling.
  const like = { contains: q };

  const [clients, cycles, invoices, findings, certificates, people] = await Promise.all([
    prisma.organization.findMany({
      where: { OR: [{ name: like }, { sector: like }, { contactName: like }] },
      take: TAKE,
      select: { id: true, name: true, country: true, sector: true },
    }),
    prisma.certificationCycle.findMany({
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
    prisma.invoice.findMany({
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
    prisma.finding.findMany({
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
    prisma.certificate.findMany({
      where: { number: like },
      take: TAKE,
      select: { id: true, number: true, cycleId: true, status: true },
    }),
    prisma.user.findMany({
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
