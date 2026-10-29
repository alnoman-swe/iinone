import { prisma } from "./db.ts";

/**
 * Writing sites, once.
 *
 * Sites are reachable from three screens — the cycle record, the client record
 * and the client portal — and they feed the manday calculation on every cycle
 * the organisation holds. The rules below (exactly one head office, never the
 * last site) therefore live here rather than in whichever action was written
 * first, so no entry point can quietly skip one.
 */

export type SiteInput = {
  name: string;
  address?: string;
  employees?: number;
  kind?: string;
  processes?: string;
};

export async function addSiteFor(organizationId: string, input: SiteInput) {
  const name = input.name.trim();
  if (!name) return null;

  // Exactly one head office, or the multi-site sample has nothing to hang off.
  const headOffices = await prisma.site.count({ where: { organizationId, isHeadOffice: true } });

  return prisma.site.create({
    data: {
      organizationId,
      name,
      address: input.address ?? "",
      employees: Math.max(0, Number(input.employees ?? 0)),
      isHeadOffice: input.kind === "HEAD_OFFICE" && headOffices === 0,
      temporary: input.kind === "TEMPORARY",
      processes: input.processes ?? "",
    },
  });
}

/**
 * Removes a site unless it is the last one the organisation has: the duration
 * tables need a headcount to sit on. Returns null when the guard refuses, so a
 * caller can say so rather than reporting a success that did not happen.
 */
export async function removeSiteById(siteId: string) {
  const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } });
  const remaining = await prisma.site.count({
    where: { organizationId: site.organizationId, id: { not: siteId } },
  });
  if (remaining === 0) return null;

  await prisma.site.delete({ where: { id: siteId } });
  return site;
}
