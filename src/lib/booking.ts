/**
 * Slot arithmetic for the shareable booking pages.
 *
 * Nothing here touches Prisma, so what a public link offers can be tested
 * without a database — which matters more than usual, because this is the one
 * calculation an unauthenticated stranger drives. The page renders slots from
 * `slotsFor`, and the action re-runs the same function before writing: a posted
 * time is never trusted, only checked against the offer that would have been
 * made.
 *
 * ponytail: everything is computed in the server's local timezone, which is the
 * certification body's. A booker in another zone sees the CB's clock, labelled.
 * Per-link timezones mean storing an IANA zone on BookingLink and formatting
 * with `Intl.DateTimeFormat` — add it when the CB books across zones.
 */

export type Window = {
  /** 0 = Sunday, matching Date.getDay(). */
  day: number;
  /** "HH:MM", 24-hour. */
  from: string;
  to: string;
};

export type Busy = { start: Date; durationMins: number };

export type LinkRules = {
  durationMins: number;
  availability: string;
  noticeHours: number;
  horizonDays: number;
};

const MIN = 60_000;
const DAY = 86_400_000;

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Minutes past midnight, or null when the string is not a time. */
export function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export const toHHMM = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The one validator. Both the editor saving a link and every reader of a stored
 * one go through this, so a window that could not be typed into the form cannot
 * be posted into the database either.
 */
export function normaliseWindows(raw: unknown): Window[] {
  if (!Array.isArray(raw)) return [];

  return raw.flatMap((w) => {
    if (typeof w !== "object" || w === null) return [];
    const { day, from, to } = w as Record<string, unknown>;
    const d = Number(day);
    if (!Number.isInteger(d) || d < 0 || d > 6) return [];
    const a = minutesOf(String(from ?? ""));
    const b = minutesOf(String(to ?? ""));
    if (a === null || b === null || b <= a) return [];
    return [{ day: d, from: toHHMM(a), to: toHHMM(b) }];
  });
}

/** Tolerant of anything a hand-edited row might hold: a bad window is dropped. */
export function parseWindows(json: string): Window[] {
  try {
    return normaliseWindows(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

export const endOf = (b: Busy) => new Date(b.start.getTime() + b.durationMins * MIN);

/** Half-open intervals: a meeting ending at 10:00 does not block one starting then. */
export const overlaps = (a: Busy, b: Busy) =>
  a.start.getTime() < endOf(b).getTime() && b.start.getTime() < endOf(a).getTime();

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type Slot = { start: Date; durationMins: number };
export type SlotDay = { date: Date; slots: Slot[] };

/**
 * Every slot a link would offer, grouped by day and already filtered against
 * what is booked. A day with nothing free is still returned, so the picker can
 * show it greyed rather than silently skipping a date the booker expected.
 */
export function slotsFor(
  link: LinkRules,
  opts: { busy?: Busy[]; now?: Date } = {},
): SlotDay[] {
  const now = opts.now ?? new Date();
  const busy = opts.busy ?? [];
  const windows = parseWindows(link.availability);
  const duration = Math.max(5, link.durationMins);
  const earliest = now.getTime() + Math.max(0, link.noticeHours) * 60 * MIN;
  const horizon = Math.min(120, Math.max(1, link.horizonDays));

  const days: SlotDay[] = [];

  for (let i = 0; i < horizon; i += 1) {
    // Built from a midnight anchor plus i days so a DST shift moves the whole
    // day rather than dropping an hour out of the middle of it.
    const date = midnight(new Date(now.getTime() + i * DAY));
    const slots: Slot[] = [];

    for (const w of windows.filter((w) => w.day === date.getDay())) {
      const from = minutesOf(w.from)!;
      const to = minutesOf(w.to)!;

      for (let m = from; m + duration <= to; m += duration) {
        const start = new Date(date.getTime() + m * MIN);
        if (start.getTime() < earliest) continue;
        const candidate = { start, durationMins: duration };
        if (busy.some((b) => overlaps(candidate, b))) continue;
        slots.push(candidate);
      }
    }

    days.push({ date, slots });
  }

  return days;
}

/** Whether a posted time is one this link would actually have offered. */
export function isOffered(
  link: LinkRules,
  start: Date,
  opts: { busy?: Busy[]; now?: Date } = {},
): boolean {
  const t = start.getTime();
  return slotsFor(link, opts).some((d) => d.slots.some((s) => s.start.getTime() === t));
}

/** The weekly pattern in one line, for a link's row in the register. */
export function describeWindows(windows: Window[]): string {
  if (windows.length === 0) return "No availability set";
  const byDay = new Map<number, Window[]>();
  for (const w of windows) byDay.set(w.day, [...(byDay.get(w.day) ?? []), w]);

  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, ws]) => `${DAY_NAMES[day].slice(0, 3)} ${ws.map((w) => `${w.from}–${w.to}`).join(", ")}`)
    .join(" · ");
}

/**
 * A URL-safe slug for a booking link. Same shape as `slug()` in forms.ts but
 * this module has to stay importable from `node --test` without React in the
 * graph, and duplicating six characters beats importing a form builder.
 */
export const linkSlug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "book";

/** Seed only. Once seeded, links are edited in the app. */
export const DEFAULT_WINDOWS: Window[] = [1, 2, 3, 4].flatMap((day) => [
  { day, from: "10:00", to: "12:30" },
  { day, from: "14:00", to: "17:00" },
]);
