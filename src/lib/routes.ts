/**
 * Which routes show a given cycle, on each of the two surfaces.
 *
 * Pure and Next-free so it can be tested directly — `refresh.ts` is the half
 * that actually talks to the cache.
 */

/** Register routes that show cycle data. */
export const registerPaths = (cycleId: string) => [
  "/register",
  "/schedule",
  "/findings",
  "/invoices",
  `/cycles/${cycleId}`,
];

/** Portal routes that show the same cycle to the client. */
export const portalPaths = (cycleId: string) => ["/portal", `/portal/${cycleId}`];
