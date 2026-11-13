import Link from "next/link";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Bell, CheckCircle, Path } from "@/components/icons";

import { byDay, isUnread, type Entry } from "@iinone/core/activity";
import { clientMarkNotificationsRead } from "@/app/portal-actions";
import { fmtTime } from "@/components/ui";

/**
 * The client's bell. Same feed as the staff one (already scoped to their
 * organisation by `feed`), but every row lands inside the portal, the list is
 * cut into days, and reading is an explicit "Mark all as read" — a client has
 * no feed page to open that would stamp it for them.
 */
export function PortalBell({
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
  /** The reader's zone: days are cut, and times read, where the client is. */
  zone: string;
}) {
  const days = byDay(entries, new Date(), zone);

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        className="bell"
        aria-label={unread === 0 ? "Notifications" : `Notifications, ${unread} new`}
      >
        <Bell size={17} aria-hidden />
        {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      <div id={id} popover="auto" className="notif portal-notif" role="dialog" aria-label="Notifications">
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div>
            <h2 className="panel-title">Notifications</h2>
            <p className="mt-0.5 text-xs text-muted">
              {unread === 0 ? "You are all caught up" : `${unread} new since you last looked`}
            </p>
          </div>
          {unread > 0 && (
            <ActionForm action={clientMarkNotificationsRead}>
              <Submit className="btn btn-quiet btn-sm">Mark all as read</Submit>
            </ActionForm>
          )}
        </div>

        {entries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 border-t border-outline-variant px-6 py-10 text-center">
            <span className="notif-glyph">
              <Bell size={16} aria-hidden />
            </span>
            <p className="text-sm text-muted">Updates on your certification will appear here.</p>
          </div>
        ) : (
          <div className="max-h-[min(60vh,28rem)] overflow-y-auto border-t border-outline-variant">
            {days.map((day) => (
              <section key={day.key}>
                <h3 className="notif-day">{day.label}</h3>
                <ol className="divide-y divide-outline-variant">
                  {day.entries.map((e) => {
                    const fresh = isUnread(e, seenAt, actorId);
                    const Icon = e.toState ? Path : CheckCircle;
                    const row = (
                      <span className="flex items-start gap-3">
                        <span className="notif-glyph" data-unread={fresh || undefined}>
                          <Icon size={15} aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm ${fresh ? "font-semibold text-ink" : "text-on-surface-variant"}`}>
                            {fresh && <span className="sr-only">New: </span>}
                            {e.toState ? `Moved to ${e.toState}` : e.action}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted">
                            {e.actorName ?? "Automatic"}, {fmtTime(e.at, zone)}
                          </span>
                        </span>
                        {fresh && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />}
                      </span>
                    );
                    return (
                      <li key={e.id}>
                        {e.cycleId ? (
                          <Link href={`/portal/${e.cycleId}`} className="notif-row">
                            {row}
                          </Link>
                        ) : (
                          <span className="notif-row">{row}</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
