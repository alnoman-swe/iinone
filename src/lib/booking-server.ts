import { prisma } from "./db.ts";
import { slotsFor } from "./booking.ts";
import type { SlotDayView } from "../components/BookingFlow.tsx";

/**
 * The I/O half of the booking pages: load what is in the way, compute the
 * offer, and format every label here on the server.
 *
 * The formatting is deliberate. The certification body keeps one clock, and a
 * booker in another timezone must read the same times a registrar reads — so
 * the strings are made once, here, and the browser is handed nothing it could
 * re-interpret.
 */

export type OfferLink = {
  id: string;
  ownerId: string | null;
  durationMins: number;
  availability: string;
  noticeHours: number;
  horizonDays: number;
};

const ACTIVE = ["REQUESTED", "CONFIRMED"];

export async function offeredDays(link: OfferLink, now = new Date()): Promise<SlotDayView[]> {
  const busy = await prisma.appointment.findMany({
    where: {
      status: { in: ACTIVE },
      start: { gte: now },
      ...(link.ownerId ? { ownerId: link.ownerId } : { bookingLinkId: link.id }),
    },
    select: { start: true, durationMins: true },
  });

  const today = now.toDateString();
  return slotsFor(link, { busy, now }).map((d) => ({
    key: d.date.toISOString(),
    dayLabel:
      d.date.toDateString() === today
        ? "Today"
        : d.date.toLocaleDateString("en-GB", { weekday: "short" }),
    dateLabel: d.date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
    slots: d.slots.map((s) => ({
      start: s.start.toISOString(),
      label: s.start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
    })),
  }));
}

/** Says whose clock the times on the page are kept in. */
export const zoneNote = () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `Times shown in ${zone.replace(/_/g, " ")}`;
};

/**
 * The three strings a diary row needs, made on the server for the same reason
 * the booking page's are: one clock, and no hydration mismatch.
 */
export function diaryLabels(at: Date, now: Date) {
  const key = at.toDateString();
  const label =
    key === now.toDateString()
      ? "Today"
      : key === new Date(now.getTime() + 86_400_000).toDateString()
        ? "Tomorrow"
        : at.toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

  return {
    dayKey: key,
    dayLabel: label,
    timeLabel: at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }),
  };
}
