import { prisma } from "@/lib/db";
import { currentActor, type Actor } from "@/lib/session";
import { canEditSettings, canSignOffTables, canViewSettings } from "@/lib/settings-access";
import { resolveTables } from "@/lib/manday/resolve";
import { stepsFrom } from "@/lib/dunning";
import { declarationBlocks } from "@/lib/settings-access";
import { computeAudit } from "@/lib/manday";
import type { FeeInput } from "@/lib/manday/fees";
import type { AuditInput } from "@/lib/manday/types";

/**
 * The I/O half of settings. Decisions live in `settings-access.ts`, the same
 * split `portal.ts` / `portal-server.ts` uses.
 */

const refuse = (why: string): never => {
  throw new Error(why);
};

/**
 * Server Actions are invocable by POST from anywhere, so not rendering a form
 * is not access control. Every settings mutation calls one of these first.
 */
export async function requireSettingsAdmin(): Promise<Actor> {
  const actor = await currentActor();
  if (!canEditSettings(actor.roles)) refuse("Not permitted: certification administrators only.");
  return actor;
}

export async function requireTableSignOff(): Promise<Actor> {
  const actor = await currentActor();
  if (!canSignOffTables(actor.roles))
    refuse("Not permitted: scheme managers and administrators only.");
  return actor;
}

export async function requireSettingsView(): Promise<Actor> {
  const actor = await currentActor();
  if (!canViewSettings(actor.roles)) refuse("Not permitted: certification body staff only.");
  return actor;
}

/**
 * The certification body row, created on first read. Upserting rather than
 * depending on the seed means a fresh database and an un-seeded one behave the
 * same, and there is never a settings screen with nothing behind it.
 */
export const getBody = () =>
  prisma.certificationBody.upsert({ where: { id: "cb" }, create: {}, update: {} });

export type Body = Awaited<ReturnType<typeof getBody>>;

/**
 * The issuer block. Every outward document — proposal, invoice, certificate,
 * payment page, email — prints this rather than a hardcoded name, which is the
 * whole point of the identity screen and, for the accreditation line, ISO
 * 17021-1 §8.3.
 */
export const issuerOf = (b: Body) => {
  const name = b.tradingName || b.legalName || "Certification body";
  const legalName = b.legalName && b.legalName !== name ? b.legalName : "";
  const accreditation = b.accreditationBody
    ? `Accredited by ${b.accreditationBody}${b.accreditationNo ? ` · ${b.accreditationNo}` : ""} to ISO/IEC 17021-1`
    : "Certification body · ISO/IEC 17021-1";

  return {
    name,
    /** Only when it differs from the trading name, so nothing is printed twice. */
    legalName,
    accreditation,
    address: [b.address, b.country].filter(Boolean).join("\n"),
    contact: [b.email, b.phone, b.website].filter(Boolean).join(" · "),
    registrations: [
      b.companyRegNo && `Reg. ${b.companyRegNo}`,
      b.taxRegNo && `Tax ${b.taxRegNo}`,
    ]
      .filter(Boolean)
      .join(" · "),
    remitTo: b.remitTo,
    /** One line for the foot of an email. */
    footer: [legalName || name, accreditation].join(" · "),
  };
};

export type Issuer = ReturnType<typeof issuerOf>;

/**
 * Read-only: every outward document calls this, and `getBody`'s upsert would
 * otherwise stamp `updatedAt` on each page view. Falls back to the upsert only
 * when the row does not exist yet.
 */
export const getIssuer = async () =>
  issuerOf((await prisma.certificationBody.findUnique({ where: { id: "cb" } })) ?? (await getBody()));

/** The fee book, in the shape `computeFees` already takes. */
export const feeBookOf = (b: Body): FeeInput => ({
  currency: b.baseCurrency,
  dayRate: b.dayRate,
  travelDaysPerVisit: b.travelDaysPerVisit,
  travelDayRate: b.travelDayRate,
  expensesPerVisit: b.expensesPerVisit,
  annualFee: b.annualFee,
  applicationFee: b.applicationFee,
  certificateFee: b.certificateFee,
  annualIncreasePercent: b.annualIncreasePercent,
});

/** Baseline tables merged with whatever this certification body has configured. */
export async function currentTables() {
  return resolveTables(await prisma.schemeTableConfig.findMany());
}

/**
 * Duration for a worked example, used by the fee screen so a rate change can be
 * seen as money before it reaches a client.
 */
export const SAMPLE_AUDIT: AuditInput = {
  schemes: [{ scheme: "ISO9001" }],
  sites: [{ id: "sample", name: "Sample site", employees: 120, isHeadOffice: true }],
  shifts: { count: 1, identical: true },
  adjustments: [],
  integrated: false,
};

export async function sampleDerivation() {
  return computeAudit(SAMPLE_AUDIT, await currentTables());
}

/**
 * Everything the invoicing side needs from configuration, in one read. Keeps
 * `invoice.ts` and `dunning.ts` pure: they take these as arguments and still
 * export the constants they fall back to.
 */
export async function billingSettings() {
  const b = await getBody();
  return {
    currency: b.baseCurrency,
    prefix: b.invoicePrefix,
    paymentTermsDays: b.paymentTermsDays,
    remitTo: b.remitTo,
    steps: stepsFrom(b.dunningOffsets),
  };
}

/**
 * ISO 17021-1 §5.2.2 — refuse to put someone near a client they have declared a
 * relationship with. Called at assignment and at review rather than checked on
 * screen, because both are Server Actions reachable by POST.
 *
 * Placed here, at the one function both paths route through, so a new caller
 * cannot forget it: `impartialityBlock()` in workflow.ts already stops an audit
 * team member reviewing their own work, and this closes the other half — the
 * person who was never on the team but should never have been near the client.
 */
export async function assertNoConflict(userId: string, cycleId: string) {
  const [cycle, declarations] = await Promise.all([
    prisma.certificationCycle.findUniqueOrThrow({
      where: { id: cycleId },
      select: { organizationId: true, organization: { select: { name: true } } },
    }),
    prisma.impartialityDeclaration.findMany({ where: { userId } }),
  ]);

  if (declarations.some((d) => declarationBlocks([d], cycle.organizationId))) {
    throw new Error(
      `Impartiality: a relationship with ${cycle.organization.name} has been declared for this person and the cooling-off period has not lapsed (ISO 17021-1 §5.2.2).`,
    );
  }
}
