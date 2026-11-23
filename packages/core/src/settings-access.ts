import type { Role } from "./domain.ts";
import { isStaff } from "./portal.ts";

/**
 * Who may change configuration. Pure predicates, tested without a database;
 * the `require*` wrappers that actually refuse live in `portal-server.ts`,
 * the same split the portal authorisation uses.
 */

/** Identity, billing, the fee book and user administration. */
export const canEditSettings = (roles: Role[]) => roles.includes("ADMIN");

/**
 * Signing a duration table off against a controlled copy is a technical act,
 * not an administrative one, so the Scheme Manager owns it too — they are the
 * role that holds the standards in the first place.
 */
export const canSignOffTables = (roles: Role[]) =>
  roles.includes("ADMIN") || roles.includes("SCHEME_MANAGER");

/** Any certification body staff may read configuration. Clients may not. */
export const canViewSettings = (roles: Role[]) => isStaff(roles);

/**
 * The audit trail has to keep pointing at a real person, so a user who appears
 * anywhere in it is deactivated by removing their roles, never deleted.
 */
export function deleteBlockedBy(counts: {
  ownedCycles: number;
  teamRoles: number;
  reviews: number;
  approvedAprs: number;
  handledCases?: number;
  decidedCases?: number;
  earnings?: number;
}): string | null {
  const held: string[] = [];
  if (counts.ownedCycles) held.push(`owns ${counts.ownedCycles} cycle(s)`);
  if (counts.teamRoles) held.push(`sat on ${counts.teamRoles} audit team(s)`);
  if (counts.reviews) held.push(`recorded ${counts.reviews} review(s)`);
  if (counts.approvedAprs) held.push(`approved ${counts.approvedAprs} APR(s)`);
  const cases = (counts.handledCases ?? 0) + (counts.decidedCases ?? 0);
  if (cases) held.push(`handled or decided ${cases} appeal(s) or complaint(s)`);
  if (counts.earnings) held.push(`has ${counts.earnings} payout line(s)`);

  return held.length === 0
    ? null
    : `This person ${held.join(", ")} and is part of the audit trail. Remove their roles instead of deleting them.`;
}

export type Declaration = { organizationId: string; expiresAt: Date | null };

/**
 * ISO 17021-1 §5.2.2 — a declared prior relationship bars the person from the
 * client until the cooling-off period lapses. A null `expiresAt` never lapses.
 */
export function declarationBlocks(
  declarations: Declaration[],
  organizationId: string,
  now = new Date(),
): boolean {
  return declarations.some(
    (d) =>
      d.organizationId === organizationId &&
      (d.expiresAt === null || d.expiresAt.getTime() > now.getTime()),
  );
}
