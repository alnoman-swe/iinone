/**
 * Wall-clock arithmetic in an arbitrary IANA timezone, with no dependency.
 *
 * The problem this exists for: a certification body keeps office hours — "Monday
 * 09:00 to 17:00" — and those hours mean nothing until you say *where*. The
 * server might run in Frankfurt, the body might be in Dhaka and the client
 * booking a call might be in São Paulo, and all three have to agree on which
 * instant was agreed. So nothing in this codebase does `new Date(y, m, d)` for a
 * booking any more: an office hour is a civil time plus a zone, and only this
 * module turns one into an instant.
 *
 * Everything is built on `Intl.DateTimeFormat`, which ships with the platform
 * and carries the tz database — reading the offset back out of a formatted date
 * is the standard way to invert it without pulling in a date library.
 */

/** Fallback when nothing is configured. Never guessed from the server's clock. */
export const DEFAULT_ZONE = "UTC";

const MIN = 60_000;
export const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Cached: building a DateTimeFormat is the expensive half of every call here. */
function partsFormatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(zone, f);
  }
  return f;
}

export function isValidZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Anything unrecognised falls back rather than throwing on a rendering path. */
export const safeZone = (zone: string | null | undefined, fallback = DEFAULT_ZONE): string =>
  zone && isValidZone(zone) ? zone : isValidZone(fallback) ? fallback : DEFAULT_ZONE;

export type Civil = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday, matching Date.getDay(). */
  weekday: number;
};

/** What a clock on the wall in `zone` reads at this instant. */
export function civilIn(zone: string, at: Date): Civil {
  const parts = partsFormatter(safeZone(zone)).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);

  const year = get("year");
  const month = get("month");
  const day = get("day");
  return {
    year,
    month,
    day,
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Minutes `zone` is ahead of UTC at this instant. Negative west of Greenwich. */
export function offsetMinutes(zone: string, at: Date): number {
  const c = civilIn(zone, at);
  const asUTC = Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second);
  return (asUTC - Math.floor(at.getTime() / 1000) * 1000) / MIN;
}

/**
 * A wall-clock time in `zone` as an absolute instant.
 *
 * Two passes: the first guesses using the offset that applies at the *UTC*
 * reading of those numbers, the second corrects it using the offset that
 * actually applies at the guessed instant. That second pass is what makes the
 * days either side of a DST change come out right — without it, every slot in
 * the week after the clocks go forward is an hour out.
 */
export function instantOf(zone: string, year: number, month: number, day: number, minutes = 0): Date {
  const wall = Date.UTC(year, month - 1, day, 0, minutes);
  const first = wall - offsetMinutes(zone, new Date(wall)) * MIN;
  return new Date(wall - offsetMinutes(zone, new Date(first)) * MIN);
}

/** Midnight-UTC marker for a civil date — a calendar day with no time in it. */
export const civilDate = (c: { year: number; month: number; day: number }) =>
  new Date(Date.UTC(c.year, c.month - 1, c.day));

/**
 * Today's date at the office in `zone`, as a calendar date (UTC midnight). What
 * "today" means for every due date, issue date and overdue check — never the
 * server's date, and never the current instant.
 */
export const todayIn = (zone: string, at: Date = new Date()) => civilDate(civilIn(zone, at));

/** `YYYY-MM-DD` as read in `zone`. The key a diary groups its days by. */
export function dayKeyIn(zone: string, at: Date): string {
  const c = civilIn(zone, at);
  return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `HH:MM` as read in `zone` — the value a `<input type="time">` takes. */
export const timeValueIn = (zone: string, at: Date) => {
  const c = civilIn(zone, at);
  return `${pad(c.hour)}:${pad(c.minute)}`;
};

export const formatIn = (zone: string, at: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: safeZone(zone) }).format(at);

export const timeIn = (zone: string, at: Date) =>
  formatIn(zone, at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const dateTimeIn = (zone: string, at: Date) =>
  formatIn(zone, at, {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** "GMT+6" — what a person recognises, rather than an offset in minutes. */
export function zoneOffsetLabel(zone: string, at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeZone(zone),
    timeZoneName: "shortOffset",
  }).formatToParts(at);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? "UTC";
}

/** "Asia/Dhaka · GMT+6", for anywhere a time is shown that somebody may act on. */
export const zoneLabel = (zone: string, at: Date = new Date()) =>
  `${safeZone(zone).replace(/_/g, " ")} · ${zoneOffsetLabel(zone, at)}`;

/**
 * Every zone the platform knows. `supportedValuesOf` is the honest list — a
 * hand-kept dropdown of "common" zones is the thing that makes an international
 * product wrong for whoever was left off it.
 */
export function zoneOptions(): string[] {
  const supported = (
    Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf;
  const list = supported ? supported("timeZone") : [];
  return list.length > 0 ? list : [DEFAULT_ZONE];
}

/** The zone the machine reading this is set to. Only ever a *suggestion*. */
export const detectZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_ZONE;
  } catch {
    return DEFAULT_ZONE;
  }
};
