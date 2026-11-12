import { api, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";
import Link from "next/link";
import { diaryLabels, editValues, tomorrowIn } from "@iinone/core/diary";
import { zoneLabel } from "@iinone/core/timezone";
import { diaryParams } from "@iinone/core/calendar";
import { Diary, type DiaryRow } from "@/components/Diary";
import { AppointmentSheet } from "@/components/AppointmentSheet";
import { LinkSimple } from "@/components/icons";
import { Callout, PageHeader } from "@/components/ui";

export const metadata = { title: "Diary" };

/**
 * The diary. What the team booked by hand and what clients booked themselves
 * are one calendar: a certification body that cannot see both in one place
 * ends up double-booking an auditor. The links that fill it live one click away.
 */
export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const { appointments, users, zone, organizations, cycles } = await api<Data<AppointmentsService["diary"]>>(
    "/appointments",
  );

  const now = new Date();
  const rows: DiaryRow[] = appointments.map((a) => ({
    ...diaryLabels(a.start, now, zone, a.durationMins),
    ...editValues(a.start, zone),
    id: a.id,
    kind: a.kind,
    title: a.title,
    start: a.start.toISOString(),
    durationMins: a.durationMins,
    status: a.status,
    location: a.location,
    notes: a.notes,
    contactName: a.contactName,
    contactEmail: a.contactEmail,
    contactPhone: a.contactPhone,
    ownerId: a.ownerId,
    ownerName: a.owner?.name ?? null,
    clientId: a.organization?.id ?? null,
    clientName: a.organization?.name ?? null,
    cycleId: a.cycle?.id ?? null,
    cycleReference: a.cycle?.reference ?? null,
    via: a.link?.name ?? null,
    cancelReason: a.cancelReason,
  }));

  const awaiting = rows.filter((r) => r.status === "REQUESTED").length;

  // The diary is kept by the people who hold audits and sell them.
  const owners = users
    .filter((u) => !u.roles.split(",").every((r) => r.trim() === "CLIENT"))
    .map((u) => ({ id: u.id, name: u.name }));
  const booking = {
    organizations,
    cycles: cycles.map((c) => ({ id: c.id, name: c.reference, organizationId: c.organizationId })),
    owners,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Diary"
        title="Diary"
        lead={`Team and client bookings in one place, shown in ${zoneLabel(zone)}.`}
        actions={
          <>
          <Link href="/appointments/links" className="btn btn-quiet">
            <LinkSimple size={16} aria-hidden />
            Booking links
          </Link>
          <AppointmentSheet
            {...booking}
            defaultDate={tomorrowIn(zone, now)}
            zone={zone}
          />
          </>
        }
      />

      {awaiting > 0 && (
        <Callout tone="warn">
          {awaiting} appointment{awaiting === 1 ? "" : "s"} requested by a client and awaiting confirmation.
        </Callout>
      )}

      <Diary rows={rows} owners={owners} now={now} zone={zone} booking={booking} {...diaryParams(await searchParams)} />
    </div>
  );
}
