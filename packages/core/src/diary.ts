import { dayKeyIn, DAY_MS, formatIn, timeIn, timeValueIn } from "./timezone.ts";

/** Labels for staff diary screens, made on the server in the zone the reader keeps. */

/**
 * The three strings a diary row needs, made on the server in the zone the
 * reader keeps. Formatting a Date in the browser instead would print whichever
 * clock that machine happens to be set to and trip hydration doing it.
 */
export function diaryLabels(at: Date, now: Date, zone: string, durationMins = 0) {
  const key = dayKeyIn(zone, at);
  const tomorrow = dayKeyIn(zone, new Date(now.getTime() + 86_400_000));

  const label =
    key === dayKeyIn(zone, now)
      ? "Today"
      : key === tomorrow
        ? "Tomorrow"
        : formatIn(zone, at, { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

  return {
    dayKey: key,
    dayLabel: label,
    timeLabel: timeIn(zone, at),
    // Read off the clock at the real end instant, so a meeting across a
    // daylight-saving change ends at the wall-clock time people will see.
    endLabel: timeIn(zone, new Date(at.getTime() + durationMins * 60_000)),
  };
}

/**
 * Tomorrow in `zone`, the sensible default when booking something by hand.
 * `dayKeyIn` already produces `YYYY-MM-DD`, which is exactly what a
 * `<input type="date">` takes.
 */
export const tomorrowIn = (zone: string, now = new Date()) =>
  dayKeyIn(zone, new Date(now.getTime() + DAY_MS));

/** The form values a diary row's edit sheet opens with. */
export const editValues = (at: Date, zone: string) => ({
  dateValue: dayKeyIn(zone, at),
  timeValue: timeValueIn(zone, at),
});
