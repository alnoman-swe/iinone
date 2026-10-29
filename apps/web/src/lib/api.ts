import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Server-side call to the Nest API, carrying the browser's session cookie.
 * The browser itself reaches the API at /api/* through the rewrite in
 * next.config.ts, so the cookie is first-party either way.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${process.env.API_URL}/api${path}`, {
    ...init,
    cache: "no-store",
    headers: { cookie: (await cookies()).toString(), "content-type": "application/json", ...init.headers },
  });
  if (res.status === 401) redirect("/login");
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status}: ${await res.text()}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
