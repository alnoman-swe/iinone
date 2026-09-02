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
  "/clients",
  "/appointments",
  `/cycles/${cycleId}`,
];

/** Portal routes that show the same cycle to the client. */
export const portalPaths = (cycleId: string) => ["/portal", `/portal/${cycleId}`];

/**
 * Where this deployment is reachable from. Public links (pay, book, enquire)
 * are pasted into emails and websites, so they cannot be relative.
 */
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** The shareable booking page for one link. */
export const bookingUrl = (slug: string) => `${appUrl()}/book/${slug}`;

/** A booker's own handle on one meeting: confirm, reschedule or cancel. */
export const appointmentUrl = (token: string) => `${appUrl()}/appointment/${token}`;

/**
 * The new-lead URL. One stable public form; `src` tags where the link was
 * shared, so the same page can be put on the website, in an email signature and
 * in a tender response and still say which of them produced the enquiry.
 */
export const enquiryUrl = (source = "") =>
  `${appUrl()}/enquire${source ? `?src=${encodeURIComponent(source)}` : ""}`;
