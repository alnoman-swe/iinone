import { notFound } from "next/navigation";
import { CalendarX, Clock, MapPin, User } from "@/components/icons";

import { prisma } from "@/lib/db";
import { requireClientCycle } from "@/lib/portal-server";
import { offeredSlots } from "@/lib/booking-server";
import { bodyZone } from "@/lib/timezone-server";
import { bodySlug } from "@/lib/settings-server";
import { dateTimeIn, safeZone } from "@/lib/timezone";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES } from "@/lib/domain";
import { BookingFlow } from "@/components/BookingFlow";
import { LocalTime } from "@/components/LocalTime";
import { Callout, Empty, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Appointments" };

/**
 * The client's own diary.
 *
 * Booking here uses the same link, the same slot arithmetic and the same action
 * as the public page — the only difference is that the meeting is attached to
 * this certification, which `bookSlot` allows only after checking the signed-in
 * client actually owns it.
 */
export default async function PortalAppointments({
  params,
}: PageProps<"/portal/[cycleId]/appointments">) {
  const slug = await bodySlug();
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { actor, cycle } = loaded;

  const [appointments, link] = await Promise.all([
    prisma.appointment.findMany({
      where: { OR: [{ cycleId }, { organizationId: cycle.organizationId }] },
      orderBy: { start: "asc" },
      include: { owner: { select: { name: true } } },
    }),
    prisma.bookingLink.findFirst({
      where: { active: true },
      orderBy: { createdAt: "asc" },
      include: { owner: { select: { name: true } } },
    }),
  ]);

  const now = new Date();
  const upcoming = appointments.filter(
    (a) => a.start >= now && ["REQUESTED", "CONFIRMED"].includes(a.status),
  );
  const past = appointments.filter((a) => !upcoming.includes(a));

  const offer = link ? await offeredSlots(link) : null;
  const officeZone = await bodyZone();

  return (
    <div className="space-y-6">
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Coming up</h2>
          <span className="stamp">{upcoming.length} booked</span>
        </div>

        {upcoming.length === 0 ? (
          <Empty>
            Nothing booked at the moment. Pick a time below and we will confirm it straight away —
            there is no waiting for a reply.
          </Empty>
        ) : (
          <ul className="border-t border-outline-variant">
            {upcoming.map((a) => (
              <li key={a.id} className="grid grid-cols-[1fr_auto] gap-4 border-b border-outline-variant px-6 py-4 last:border-b-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      {a.title || APPOINTMENT_KINDS[a.kind as keyof typeof APPOINTMENT_KINDS]}
                    </span>
                    <Tag pen={STATUS_PEN[a.status] ?? "muted"}>
                      {APPOINTMENT_STATUSES[a.status as keyof typeof APPOINTMENT_STATUSES] ?? a.status}
                    </Tag>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock size={13} aria-hidden />
                      <LocalTime
                        iso={a.start.toISOString()}
                        zone={safeZone(a.timeZone, officeZone)}
                        fallback={dateTimeIn(safeZone(a.timeZone, officeZone), a.start)}
                      />
                      <span>· {a.durationMins} min</span>
                    </span>
                    {a.owner && (
                      <span className="inline-flex items-center gap-1.5">
                        <User size={13} aria-hidden />
                        {a.owner.name}
                      </span>
                    )}
                    {a.location && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin size={13} aria-hidden />
                        {a.location}
                      </span>
                    )}
                  </div>
                  {a.notes && <p className="mt-2 max-w-prose text-xs leading-relaxed">{a.notes}</p>}
                </div>
                <a className="btn btn-quiet btn-sm self-start" href={`/${slug}/appointment/${a.token}`}>
                  Manage
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {link ? (
        <section className="space-y-4">
          <header>
            <h2 className="page-title text-xl">Book a time with us</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Anything you want to talk through — scope, findings, the next audit window. Pick a slot
              and it goes straight into our diary.
            </p>
          </header>

          <BookingFlow
            link={{
              body: slug,
              slug: link.slug,
              name: link.name,
              purpose: link.purpose,
              durationMins: link.durationMins,
              ownerName: link.owner?.name ?? null,
              location: link.location,
              kindLabel:
                APPOINTMENT_KINDS[link.kind as keyof typeof APPOINTMENT_KINDS] ?? "Appointment",
            }}
            slots={offer!.slots}
            bodyZone={offer!.zone}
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
        <Callout tone="info" title="Self-service booking is not open yet">
          Email us and we will find a time. Once we publish a booking link it appears on this page.
        </Callout>
      )}

      {past.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Earlier</h2>
            <span className="stamp">{past.length} on the record</span>
          </div>
          <ul className="border-t border-outline-variant">
            {past.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-outline-variant px-6 py-3 last:border-b-0">
                {a.status === "CANCELLED" && <CalendarX size={14} className="text-faint" aria-hidden />}
                <span className="text-sm">
                  {a.title || APPOINTMENT_KINDS[a.kind as keyof typeof APPOINTMENT_KINDS]}
                </span>
                <span className="stamp">
                  {dateTimeIn(safeZone(a.timeZone, officeZone), a.start)}
                </span>
                <Tag pen={STATUS_PEN[a.status] ?? "muted"}>
                  {APPOINTMENT_STATUSES[a.status as keyof typeof APPOINTMENT_STATUSES] ?? a.status}
                </Tag>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
