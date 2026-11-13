/**
 * Calendar-grid arithmetic on `YYYY-MM-DD` day keys.
 *
 * Every key here was already read in the office's zone on the server, so the
 * grid only does civil-date maths on it — in UTC, where no day is 23 or 25
 * hours long — and never consults the browser's clock.
 */

const parse = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const keyOf = (d: Date) => d.toISOString().slice(0, 10);

/** A real `YYYY-MM-DD` date — what a `?date=` in the URL must be before the grid trusts it. */
export const isDayKey = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime()) && keyOf(parse(s)) === s;

export const addDays = (key: string, n: number) => {
  const d = parse(key);
  d.setUTCDate(d.getUTCDate() + n);
  return keyOf(d);
};

export const addMonthsKey = (key: string, n: number) => {
  const d = parse(key);
  // Pin to the 1st first, so 31 Jan + 1 month is February, not 3 March.
  return keyOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};

/** Monday of the week holding `key` — ISO weeks, as a European office keeps them. */
export const weekStart = (key: string) => addDays(key, -((parse(key).getUTCDay() + 6) % 7));

export const weekDays = (key: string) => Array.from({ length: 7 }, (_, i) => addDays(weekStart(key), i));

/** Whole weeks covering the month holding `key`: five or six rows of seven keys. */
export function monthGrid(key: string): string[][] {
  const first = key.slice(0, 8) + "01";
  const month = key.slice(0, 7);
  const weeks: string[][] = [];
  for (let start = weekStart(first); weeks.length === 0 || start.startsWith(month); start = addDays(start, 7))
    weeks.push(weekDays(start));
  return weeks;
}

/**
 * Formats a day key in en-GB, the same locale the server labels are written in.
 *
 * Only the words are kept and joined with spaces: Node and the browser ship
 * different CLDR data ("Wednesday, 18 November" vs "Wednesday 18 November"),
 * and text that differs between the server render and the browser's breaks
 * hydration.
 */
export const fmtKey = (key: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" })
    .formatToParts(parse(key))
    .filter((p) => p.type !== "literal")
    .map((p) => p.value)
    .join(" ");

export const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * Side-by-side columns for one day's overlapping events. Each event gets a
 * column and the column count of the cluster it overlaps with, so a cluster
 * of three splits its width in three while a lone event keeps the full width.
 */
export function layoutDay<T extends { start: number; end: number }>(events: T[]) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (T & { col: number; cols: number })[] = [];
  let cluster: (T & { col: number; cols: number })[] = [];
  let clusterEnd = -1;
  const close = () => {
    const cols = Math.max(0, ...cluster.map((e) => e.col)) + 1;
    for (const e of cluster) e.cols = cols;
    out.push(...cluster);
    cluster = [];
  };
  for (const e of sorted) {
    if (e.start >= clusterEnd && cluster.length) close();
    // First column whose last event has already finished.
    let col = 0;
    while (cluster.some((c) => c.col === col && c.end > e.start)) col++;
    cluster.push({ ...e, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, e.end);
  }
  if (cluster.length) close();
  return out;
}

const VIEWS = ["DAY", "WEEK", "MONTH", "LIST"] as const;

/** `?view=week&date=2026-11-12` → what the diary opens on. Anything unrecognised is ignored, not trusted. */
export function diaryParams(sp: Record<string, string | string[] | undefined>) {
  const view = String(sp.view ?? "").toUpperCase();
  return {
    initialView: (VIEWS as readonly string[]).includes(view) ? (view as (typeof VIEWS)[number]) : undefined,
    initialDate: isDayKey(sp.date) ? sp.date : undefined,
  };
}
