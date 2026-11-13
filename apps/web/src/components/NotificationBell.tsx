import Link from "next/link";
import { Bell } from "@/components/icons";

import { describe, isUnread, type Entry } from "@iinone/core/activity";
import { fmtTime } from "@/components/ui";

/**
 * The feed, folded into the chrome.
 *
 * Activity used to be a nav destination, which gave a peripheral thing the same
 * standing as the registers. A bell says the same thing in one glyph: a number
 * when something happened, nothing when it did not.
 *
 * The panel is the native `popover` — top layer, light dismiss and Escape for
 * free — so this stays a server component with the rows already in hand. The
 * count clears when you open the full feed, which is the page that stamps seen.
 */
export function NotificationBell({
  id,
  entries,
  unread,
  seenAt,
  actorId,
  zone,
}: {
  /** Unique per instance: the spine and the mobile strip each render one. */
  id: string;
  entries: Entry[];
  unread: number;
  seenAt: Date | null;
  actorId: string;
  /** The reader's zone, actor.zone. */
  zone: string;
}) {
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        className="bell"
        aria-label={unread === 0 ? "Activity" : `Activity, ${unread} new`}
      >
        <Bell size={15} aria-hidden />
        {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      <div id={id} popover="auto" className="notif" role="dialog" aria-label="Activity">
        <div className="panel-head">
          <h2 className="panel-title">Activity</h2>
          <span className="stamp">{unread === 0 ? "Nothing new" : `${unread} new`}</span>
        </div>

        {entries.length === 0 ? (
          <p className="px-6 pb-5 text-sm text-muted">
            Nothing recorded yet. The feed fills as work happens.
          </p>
        ) : (
          <ol className="max-h-[60vh] divide-y divide-outline-variant overflow-y-auto border-t border-outline-variant">
            {entries.map((e) => {
              const row = (
                <>
                  <span className="flex items-baseline gap-2">
                    {isUnread(e, seenAt, actorId) && (
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pen-blue" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 text-sm">
                      {isUnread(e, seenAt, actorId) && <span className="sr-only">New: </span>}
                      {describe(e)}
                    </span>
                    <span className="num shrink-0 text-xs text-muted">{fmtTime(e.at, zone)}</span>
                  </span>
                  <span className="stamp mt-0.5 block whitespace-normal">
                    {e.actorName ?? "Public form"}
                    {e.clientName && ` · ${e.clientName}`}
                  </span>
                </>
              );
              return (
                <li key={e.id}>
                  {e.cycleId ? (
                    <Link href={`/cycles/${e.cycleId}`} className="notif-row">
                      {row}
                    </Link>
                  ) : (
                    <span className="notif-row">{row}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <footer className="border-t border-outline-variant px-6 py-3">
          <Link href="/activity" className="text-xs font-semibold hover:text-ink">
            Open the full feed →
          </Link>
        </footer>
      </div>
    </>
  );
}
