import { prisma } from "@/lib/db";
import { diaryLabels, editValues, tomorrowIn } from "@/lib/booking-server";
import { displayZone } from "@/lib/timezone-server";
import { dayKeyIn } from "@/lib/timezone";
import { Diary, type DiaryRow } from "@/components/Diary";
import { AppointmentSheet } from "@/components/AppointmentSheet";

export const metadata = { title: "Client appointments" };

/** This client's diary — the same component the whole-register diary uses. */
export default async function ClientAppointments({
  params,
}: PageProps<"/clients/[id]/appointments">) {
  const { id } = await params;

  const [appointments, users, client, cycles] = await Promise.all([
    prisma.appointment.findMany({
      where: { organizationId: id },
      orderBy: { start: "asc" },
      include: {
        owner: { select: { name: true } },
        cycle: { select: { id: true, reference: true } },
        link: { select: { name: true } },
      },
    }),
    prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
    prisma.organization.findUnique({ where: { id }, select: { id: true, name: true } }),
    prisma.certificationCycle.findMany({
      where: { organizationId: id },
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true, organizationId: true },
    }),
  ]);

  const now = new Date();
  const zone = await displayZone();
  const rows: DiaryRow[] = appointments.map((a) => ({
    ...diaryLabels(a.start, now, zone),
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
    clientId: null,
    clientName: null,
    cycleId: a.cycle?.id ?? null,
    cycleReference: a.cycle?.reference ?? null,
    via: a.link?.name ?? null,
    cancelReason: a.cancelReason,
  }));

  const owners = users
    .filter((u) => !u.roles.split(",").every((r) => r.trim() === "CLIENT"))
    .map((u) => ({ id: u.id, name: u.name }));

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <AppointmentSheet
          organizations={client ? [client] : []}
          cycles={cycles.map((c) => ({ id: c.id, name: c.reference, organizationId: c.organizationId }))}
          owners={owners}
          defaultOrganizationId={id}
          defaultDate={tomorrowIn(zone, now)}
          zone={zone}
        />
      </div>

      <Diary
        rows={rows}
        owners={owners}
        now={now}
        todayKey={dayKeyIn(zone, now)}
        zone={zone}
        showClient={false}
      />
    </div>
  );
}
