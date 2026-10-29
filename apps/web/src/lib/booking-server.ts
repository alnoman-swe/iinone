import { prisma } from "./db.ts";
import { openSlots } from "./booking.ts";
import { bodyZone } from "./timezone-server.ts";
import { dayKeyIn, DAY_MS, formatIn, safeZone, timeIn, timeValueIn } from "./timezone.ts";

/**
 * The I/O half of the booking pages: load what is in the way, and compute the
 * offer in the zone the office hours are written in.
 *
 * What is deliberately *not* here is formatting for the person booking. Slots
 * leave as absolute instants, because the visitor's browser is the only thing
 * that knows what clock they read — see `BookingFlow`, which groups and labels
 * them there. Staff screens are the other way round: they read one known zone,
 * so their labels are made here, where they cannot drift on hydration.
 */

export type OfferLink = {
  id: string;
  ownerId: string | null;
  durationMins: number;
  availability: string;
  noticeHours: number;
  horizonDays: number;
  timeZone: string;
};

const ACTIVE = ["REQUESTED", "CONFIRMED"];

/** Every free instant this link would offer, as ISO strings, plus its own zone. */
export async function offeredSlots(
  link: OfferLink,
  now = new Date(),
  /** An appointment being moved: its own time must not block the new one. */
  exclude?: string,
): Promise<{ slots: string[]; zone: string }> {
  const busy = await prisma.appointment.findMany({
    where: {
      status: { in: ACTIVE },
      start: { gte: now },
      ...(exclude ? { id: { not: exclude } } : {}),
      ...(link.ownerId ? { ownerId: link.ownerId } : { bookingLinkId: link.id }),
    },
    select: { start: true, durationMins: true },
  });

  const zone = safeZone(link.timeZone, await bodyZone());
  return {
    zone,
    slots: openSlots({ ...link, timeZone: zone }, { busy, now }).map((s) => s.start.toISOString()),
  };
}

/**
 * The three strings a diary row needs, made on the server in the zone the
 * reader keeps. Formatting a Date in the browser instead would print whichever
 * clock that machine happens to be set to and trip hydration doing it.
 */
export function diaryLabels(at: Date, now: Date, zone: string) {
  const key = dayKeyIn(zone, at);
  const tomorrow = dayKeyIn(zone, new Date(now.getTime() + 86_400_000));

  const label =
    key === dayKeyIn(zone, now)
      ? "Today"
      : key === tomorrow
        ? "Tomorrow"
        : formatIn(zone, at, { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

  return { dayKey: key, dayLabel: label, timeLabel: timeIn(zone, at) };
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
