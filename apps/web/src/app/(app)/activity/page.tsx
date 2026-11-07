import Link from "next/link";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { cookies } from "next/headers";
import { api } from "@/lib/api";
import { currentActor } from "@/lib/session";
import { isClient } from "@iinone/core/portal";
import { byDay, describe, isUnread } from "@iinone/core/activity";
import type { Entry } from "@iinone/core/activity";
import { Empty, fmtTime, PageHeader, Stat, StatRow } from "@/components/ui";

export const metadata = { title: "Activity" };

/**
 * What changed, and whether you have seen it.
 *
 * The audit log is already append-only and already written by every action in
 * the product, so this is a reading of it rather than a second store. Opening
 * the page is what marks it seen — stamped in `after()` so the write never
 * blocks the response, and read into `seenAt` beforehand so this render still
 * shows what was new when you arrived.
 */
export default async function ActivityPage() {
  const actor = await currentActor();
  // The layout redirects a client too, but a page and its layout render
  // together — without this, opening the feed as a client still stamps it seen.
  if (isClient(actor.roles)) redirect("/portal");

  const seenAt = actor.activitySeenAt;
  const entries = await api<Entry[]>("/activity");
  // after() runs once the response is sent, when request APIs are gone: take the cookie now.
  const cookie = (await cookies()).toString();

  after(async () => {
    await fetch(`${process.env.API_URL}/api/activity/seen`, { method: "POST", headers: { cookie } });
    // The unread badge lives in the spine, which is a layout — without this it
    // goes on claiming unread items you have just read.
    revalidatePath("/", "layout");
  });

  const unread = entries.filter((e) => isUnread(e, seenAt, actor.id)).length;
  const days = byDay(entries, new Date());

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Activity"
        title={unread === 0 ? "Nothing new since you last looked" : `${unread} new since you last looked`}
        lead="Every state change, decision, invoice and form submission across the register, newest first. Your own actions are never counted as news."
      />

      <StatRow>
        <Stat label="New to you" value={String(unread)} note="Since you last opened this" />
        <Stat label="Shown" value={String(entries.length)} note="Most recent entries" />
        <Stat label="Days covered" value={String(days.length)} note="With something recorded" />
      </StatRow>

      {entries.length === 0 ? (
        <section className="panel">
          <Empty>Nothing recorded yet. The feed fills as work happens.</Empty>
        </section>
      ) : (
        days.map((day) => (
          <section key={day.key} className="reveal panel">
            <div className="panel-head">
              <h2 className="panel-title">{day.label}</h2>
              <span className="stamp">{day.entries.length} {day.entries.length === 1 ? "entry" : "entries"}</span>
            </div>
            <ol className="divide-y divide-outline-variant">
              {day.entries.map((e) => {
                const fresh = isUnread(e, seenAt, actor.id);
                return (
                  <li
                    key={e.id}
                    className="grid grid-cols-[3.5rem_1fr] gap-3 px-6 py-3 md:grid-cols-[3.5rem_1fr_10rem]"
                  >
                    <span className="num text-xs text-muted">{fmtTime(e.at)}</span>
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        {fresh && (
                          <span
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pen-blue"
                            aria-hidden
                          />
                        )}
                        <span className="text-sm">
                          {fresh && <span className="sr-only">New: </span>}
                          {describe(e)}
                        </span>
                      </div>
                      <div className="stamp mt-0.5 whitespace-normal">
                        {e.actorName ?? "Public form"}
                        {e.detail && ` · ${e.detail}`}
                      </div>
                    </div>
                    <span className="stamp truncate md:text-right">
                      {e.cycleId ? (
                        <Link href={`/cycles/${e.cycleId}`} className="hover:text-ink">
                          {e.clientName ?? e.cycleReference}
                        </Link>
                      ) : (
                        (e.clientName ?? "")
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}
