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

/**
 * Public paths live under the certification body's own slug, because whoever
 * follows them has no session to say which body they are dealing with.
 */
export const publicPath = (body: string, rest: string) => `/${body}${rest}`;

/** The shareable booking page for one link. */
export const bookingUrl = (body: string, slug: string) => `${appUrl()}${publicPath(body, `/book/${slug}`)}`;

/** A booker's own handle on one meeting: confirm, reschedule or cancel. */
export const appointmentUrl = (body: string, token: string) =>
  `${appUrl()}${publicPath(body, `/appointment/${token}`)}`;

/** The payment page for one intent. */
export const payUrl = (body: string, token: string) => `${appUrl()}${publicPath(body, `/pay/${token}`)}`;

/**
 * The new-lead URL. One stable public form; `src` tags where the link was
 * shared, so the same page can be put on the website, in an email signature and
 * in a tender response and still say which of them produced the enquiry.
 */
export const enquiryUrl = (body: string, source = "") =>
  `${appUrl()}${publicPath(body, "/enquire")}${source ? `?src=${encodeURIComponent(source)}` : ""}`;

/** The public check for one certificate: printed on it, shareable by the holder. */
export const verifyUrl = (body: string, number: string) =>
  `${appUrl()}${publicPath(body, "/verify")}?number=${encodeURIComponent(number)}`;

/**
 * A signed-in page linked from an email. Goes through the login screen with
 * `next`, so a signed-out reader lands on the page after signing in and a
 * signed-in one is sent straight on.
 */
export const signInUrl = (path: string) => `${appUrl()}/login?next=${encodeURIComponent(path)}`;
