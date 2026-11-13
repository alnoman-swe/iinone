/**
 * What changed, and whether you have seen it.
 *
 * Unread is derived from one timestamp on the user rather than stored per
 * event. A Notification row for every user × every event would buy per-item
 * read state, which nothing in this product asks for, at the cost of a table
 * that grows faster than the audit log it mirrors.
 *
 * Pure. The queries live in the pages that use it.
 */

import { civilDate, civilIn, dayKeyIn, DAY_MS } from "./timezone.ts";

export type Entry = {
  id: string;
  at: Date;
  action: string;
  fromState: string;
  toState: string;
  detail: string;
  actorId: string | null;
  actorName: string | null;
  cycleId: string | null;
  cycleReference: string | null;
  clientName: string | null;
};

/**
 * Your own actions are never news to you. Everything since you last looked is.
 * A user who has never opened the feed sees everything they did not cause,
 * which is the right reading of a new account rather than a silent zero.
 */
export const isUnread = (e: Entry, seenAt: Date | null, actorId: string) =>
  e.actorId !== actorId && (seenAt === null || e.at.getTime() > seenAt.getTime());

export const unreadCount = (entries: Entry[], seenAt: Date | null, actorId: string) =>
  entries.reduce((n, e) => n + (isUnread(e, seenAt, actorId) ? 1 : 0), 0);

/** A state change reads as an arrow; everything else is its own sentence. */
export function describe(e: Entry): string {
  if (e.fromState && e.toState) return `${e.action} · ${e.fromState} → ${e.toState}`;
  return e.action;
}

export type Day = { key: string; label: string; entries: Entry[] };


/**
 * The feed, cut into days. A flat list of forty timestamps is unreadable;
 * "Today / Yesterday / a date" is how anybody actually scans one.
 */
export function byDay(entries: Entry[], now: Date, zone: string): Day[] {
  const todayDate = civilDate(civilIn(zone, now));
  const today = todayDate.toISOString().slice(0, 10);
  const yesterday = new Date(todayDate.getTime() - DAY_MS).toISOString().slice(0, 10);

  const days = new Map<string, Entry[]>();
  for (const e of [...entries].sort((a, b) => b.at.getTime() - a.at.getTime())) {
    const key = dayKeyIn(zone, e.at);
    const bucket = days.get(key);
    if (bucket) bucket.push(e);
    else days.set(key, [e]);
  }

  return [...days].map(([key, list]) => ({
    key,
    label:
      key === today
        ? "Today"
        : key === yesterday
          ? "Yesterday"
          : new Date(key).toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "numeric",
              timeZone: "UTC",
            }),
    entries: list,
  }));
}
