import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDots, Clock, User } from "@/components/icons";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { offeredSlots } from "@/lib/booking-server";
import { bodyZone } from "@/lib/timezone-server";
import { bodySlug } from "@/lib/settings-server";
import { dateTimeIn, formatIn, safeZone } from "@/lib/timezone";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES } from "@iinone/core/domain";
import { BookingFlow } from "@/components/BookingFlow";
import { AppointmentCard, type PortalAppointment } from "@/components/PortalAppointments";
import { Callout, Empty, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Appointments" };

const kindOf = (k: string) => APPOINTMENT_KINDS[k as keyof typeof APPOINTMENT_KINDS] ?? "Appointment";
const statusOf = (s: string) => APPOINTMENT_STATUSES[s as keyof typeof APPOINTMENT_STATUSES] ?? s;

/**
 * The client's own diary.
 *
 * One table, two surfaces: every row here is the same Appointment the staff
 * diary reads, so a booking, a move or a cancellation on either side is on the
 * other the moment it lands. Booking uses the same slot arithmetic and action
 * as the public page; managing happens here, never on the public token page.
 */
export default async function PortalAppointments({
  params,
  searchParams,
}: PageProps<"/portal/[cycleId]/appointments">) {
  const slug = await bodySlug();
  const { cycleId } = await params;
  const { type, booked } = await searchParams;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;

  const [appointments, links, officeZone] = await Promise.all([
    prisma.appointment.findMany({
      where: { OR: [{ cycleId }, { organizationId: cycle.organizationId }] },
      orderBy: { start: "asc" },
      include: { owner: { select: { name: true } }, link: true },
    }),
    prisma.bookingLink.findMany({
      where: { active: true },
      orderBy: { createdAt: "asc" },
      include: { owner: { select: { name: true } } },
    }),
    bodyZone(),
  ]);

  // Links that open a sales lead are for strangers. A client books the ones
  // meant for existing clients, and falls back to anything open.
  const clientLinks = links.filter((l) => !l.createsLead);
  const offered = clientLinks.length ? clientLinks : links;
  const link = offered.find((l) => l.slug === type) ?? offered[0];

  const now = new Date();
  const upcoming = appointments.filter((a) => a.start >= now && ["REQUESTED", "CONFIRMED"].includes(a.status));
  const past = appointments.filter((a) => !upcoming.includes(a)).reverse();

  const [offer, cards] = await Promise.all([
    link ? offeredSlots(link) : null,
    Promise.all(
      upcoming.map(async (a): Promise<PortalAppointment> => {
        const zone = safeZone(a.timeZone, officeZone);
        return {
          id: a.id,
          title: a.title || kindOf(a.kind),
          kindLabel: kindOf(a.kind),
          status: a.status,
          statusLabel: statusOf(a.status),
          startIso: a.start.toISOString(),
          zone,
          fallback: dateTimeIn(zone, a.start),
          tile: {
            day: formatIn(zone, a.start, { day: "numeric" }),
            month: formatIn(zone, a.start, { month: "short" }),
            weekday: formatIn(zone, a.start, { weekday: "short" }),
          },
          durationMins: a.durationMins,
          ownerName: a.owner?.name ?? null,
          location: a.location,
          notes: a.notes,
          slots: a.link?.active ? (await offeredSlots(a.link, now, a.id)).slots : null,
        };
      }),
    ),
  ]);

  return (
    <div className="space-y-6">
      {booked && (
        <Callout tone="success" title="You are booked in">
          The appointment is in our diary and a confirmation is on its way to {actor.email}.
        </Callout>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Upcoming</h2>
          <span className="stamp">
            {upcoming.length === 0 ? "Nothing booked" : `${upcoming.length} booked`}
          </span>
        </div>
        {cards.length === 0 ? (
          <Empty>Nothing booked at the moment. Choose a meeting below and pick a time that suits you.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">
            {cards.map((a) => (
              <AppointmentCard key={a.id} appt={a} />
            ))}
          </ul>
        )}
      </section>

      {link && offer ? (
        <section className="space-y-4" id="book">
          <header>
            <h2 className="font-display text-xl font-semibold tracking-tight">Book a meeting</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Pick a time and it goes straight into our diary. You can move or cancel it here later.
            </p>
          </header>

          {offered.length > 1 && (
            <nav aria-label="Meeting type" className="grid gap-3 sm:grid-cols-2">
              {offered.map((l) => (
                <Link
                  key={l.id}
                  href={`/portal/${cycle.id}/appointments?type=${l.slug}#book`}
                  aria-current={l.id === link.id ? "true" : undefined}
                  scroll={false}
                  className="panel panel-interactive block px-5 py-4 aria-[current]:border-primary aria-[current]:ring-1 aria-[current]:ring-primary"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarDots size={16} className="text-primary" aria-hidden />
                    {l.name}
                  </span>
                  {l.purpose && <span className="mt-1 block text-xs leading-relaxed text-muted">{l.purpose}</span>}
                  <span className="mt-2 flex flex-wrap gap-x-4 text-xs text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} aria-hidden /> {l.durationMins} min
                    </span>
                    {l.owner && (
                      <span className="inline-flex items-center gap-1">
                        <User size={12} aria-hidden /> {l.owner.name}
                      </span>
                    )}
                  </span>
                </Link>
              ))}
            </nav>
          )}

          <BookingFlow
            key={link.id}
            link={{
              body: slug,
              slug: link.slug,
              name: link.name,
              purpose: link.purpose,
              durationMins: link.durationMins,
              ownerName: link.owner?.name ?? null,
              location: link.location,
              kindLabel: kindOf(link.kind),
            }}
            slots={offer.slots}
            bodyZone={offer.zone}
            cycleId={cycle.id}
            askStandards={false}
            prefill={{
              contactName: actor.name,
              contactEmail: actor.email,
              company: cycle.organization.name,
            }}
          />
        </section>
      ) : (
        <Callout tone="info" title="Online booking is not open yet">
          Email us and we will find a time. Once we open booking it appears on this page.
        </Callout>
      )}

      {past.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">History</h2>
            <span className="stamp">{past.length} earlier</span>
          </div>
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">
            {past.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-6 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{a.title || kindOf(a.kind)}</span>
                  <span className="block text-xs text-muted">
                    {dateTimeIn(safeZone(a.timeZone, officeZone), a.start)}
                    {a.owner && `, with ${a.owner.name}`}
                    {a.status === "CANCELLED" && a.cancelReason && `. ${a.cancelReason}`}
                  </span>
                </span>
                <Tag pen={STATUS_PEN[a.status] ?? "muted"}>
                  {a.status === "CONFIRMED" ? "Held" : statusOf(a.status)}
                </Tag>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
