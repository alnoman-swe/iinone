import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

/**
 * Server-side calls to the Nest API, carrying the browser's session cookie.
 * The browser itself reaches the API at /api/* through the rewrite in
 * next.config.ts, so the cookie is first-party either way.
 *
 * Response types come from the API's own services:
 *   api<Data<ClientsService["overview"]>>(`/clients/${id}`)
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Data<F extends (...args: any) => any> = Awaited<ReturnType<F>>;

// ponytail: any string shaped exactly like Date.toJSON() comes back a Date, so the
// API's Prisma types hold on this side. Switch to superjson if a text field ever
// legitimately holds one.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const revive = (_: string, v: unknown) => (typeof v === "string" && ISO.test(v) ? new Date(v) : v);

async function call(path: string, init: RequestInit) {
  // The browser's address, for the records that must say where an act came from (an e-signature).
  const from = (await headers()).get("x-forwarded-for");
  return fetch(`${process.env.API_URL}/api${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      cookie: (await cookies()).toString(),
      "content-type": "application/json",
      ...(from ? { "x-forwarded-for": from } : {}),
      ...init.headers,
    },
  });
}

const parse = async (res: Response) => (res.status === 204 ? undefined : JSON.parse(await res.text(), revive));

/** For pages: 401 goes to login, 404 is a not-found page, anything else unexpected throws. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await call(path, init);
  if (res.status === 401) redirect("/login");
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status}: ${await res.text()}`);
  return parse(res);
}

/** For lookups where "no such record" is an answer to show, not a not-found page. */
export async function lookup<T>(path: string): Promise<T | null> {
  const res = await call(path, {});
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}: ${await res.text()}`);
  return parse(res);
}

/** The API's own words for a refusal, else a plain sentence for the status. */
async function refusal(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  let message: unknown;
  try {
    message = JSON.parse(body).message;
  } catch {
    /* not JSON: an HTML error page from a proxy, say */
  }
  if (Array.isArray(message)) message = message.join(". ");
  // A 5xx message is the server's business, not the user's.
  if (typeof message === "string" && message && res.status < 500) return message;
  if (res.status === 403) return "You don't have permission to do that.";
  if (res.status === 404) return "That record no longer exists. Refresh the page and try again.";
  if (res.status === 409) return "Someone else changed this just now. Refresh the page and try again.";
  if (res.status === 413) return "That file is over 10 MB. Split it or compress it first.";
  if (res.status === 429) return "Too many requests. Wait a moment and try again.";
  console.error(`API ${res.status}: ${body.slice(0, 500)}`);
  return "Something went wrong on our side. Try again in a moment.";
}

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

/**
 * For server actions: every refusal or failure comes back as `{ error }` for
 * the form to show — never a throw, so one bad request cannot take down the
 * page. Only an expired session leaves, to the login page.
 */
export async function send<T = void>(
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ data: T } | { error: string }> {
  let res: Response;
  try {
    res = await call(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    console.error(`${method} ${path} unreachable`, e);
    return { error: OFFLINE };
  }
  if (res.status === 401) redirect("/login");
  if (!res.ok) return { error: await refusal(res) };
  return { data: await parse(res) };
}

/** For an upload: the form goes on to the API as the same multipart body. */
export async function sendForm<T = void>(path: string, form: FormData): Promise<{ data: T } | { error: string }> {
  let res: Response;
  try {
    res = await fetch(`${process.env.API_URL}/api${path}`, {
      method: "POST",
      body: form,
      cache: "no-store",
      headers: { cookie: (await cookies()).toString() },
    });
  } catch (e) {
    console.error(`POST ${path} unreachable`, e);
    return { error: OFFLINE };
  }
  if (res.status === 401) redirect("/login");
  if (!res.ok) return { error: await refusal(res) };
  return { data: await parse(res) };
}
