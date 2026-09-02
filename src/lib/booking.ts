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
 * Availability is a *civil* pattern — "Monday 09:00 to 17:00" — which only
 * becomes an instant once you say where. Every link therefore carries the zone
 * its hours are kept in, and this module never reads the machine's own clock:
 * the same link offers the same instants whether the server runs in Frankfurt
 * or Dhaka. `timezone.ts` holds the conversion.
 */

import { civilDate, civilIn, DAY_MS, DEFAULT_ZONE, instantOf, safeZone } from "./timezone.ts";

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
  /** IANA zone the availability windows are written in. */
  timeZone?: string;
};

const MIN = 60_000;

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

export type Slot = { start: Date; durationMins: number };
/** `date` is the civil day as a midnight-UTC marker — format it in UTC. */
export type SlotDay = { date: Date; slots: Slot[] };

/**
 * Every slot a link would offer, by civil day in the link's own zone, already
 * filtered against what is booked. A day with nothing free is still returned,
 * so a picker can grey it rather than silently skipping a date somebody
 * expected to see.
 *
 * Days are walked as *calendar* dates and each slot is converted from its wall
 * time — not by adding 24 hours repeatedly, which drifts by an hour across a
 * daylight-saving change and would quietly move every slot after it.
 */
export function slotsFor(
  link: LinkRules,
  opts: { busy?: Busy[]; now?: Date } = {},
): SlotDay[] {
  const now = opts.now ?? new Date();
  const busy = opts.busy ?? [];
  const zone = safeZone(link.timeZone, DEFAULT_ZONE);
  const windows = parseWindows(link.availability);
  const duration = Math.max(5, link.durationMins);
  const earliest = now.getTime() + Math.max(0, link.noticeHours) * 60 * MIN;
  const horizon = Math.min(120, Math.max(1, link.horizonDays));

  const from = civilDate(civilIn(zone, now)).getTime();
  const days: SlotDay[] = [];

  for (let i = 0; i < horizon; i += 1) {
    const date = new Date(from + i * DAY_MS);
    const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    const slots: Slot[] = [];
    const taken = new Set<number>();

    for (const w of windows.filter((w) => w.day === date.getUTCDay())) {
      const opens = minutesOf(w.from)!;
      const closes = minutesOf(w.to)!;

      for (let minute = opens; minute + duration <= closes; minute += duration) {
        const start = instantOf(zone, y, m, d, minute);
        if (start.getTime() < earliest) continue;
        // Two wall times collapse onto one instant inside a spring-forward gap.
        if (taken.has(start.getTime())) continue;
        const candidate = { start, durationMins: duration };
        if (busy.some((b) => overlaps(candidate, b))) continue;
        taken.add(start.getTime());
        slots.push(candidate);
      }
    }

    days.push({ date, slots });
  }

  return days;
}

/** Every free slot as a flat list, for a picker that groups by the viewer's zone. */
export const openSlots = (link: LinkRules, opts: { busy?: Busy[]; now?: Date } = {}) =>
  slotsFor(link, opts).flatMap((d) => d.slots);

/** Whether a posted time is one this link would actually have offered. */
export function isOffered(
  link: LinkRules,
  start: Date,
  opts: { busy?: Busy[]; now?: Date } = {},
): boolean {
  const t = start.getTime();
  return openSlots(link, opts).some((s) => s.start.getTime() === t);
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
