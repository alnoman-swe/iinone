import { api, type Data } from "@/lib/api";
import type { ClientsService } from "api/clients/clients.service";
import { diaryLabels, editValues, tomorrowIn } from "@iinone/core/diary";
import { currentActor } from "@/lib/session";
import { DEFAULT_ZONE, safeZone } from "@iinone/core/timezone";
import { diaryParams } from "@iinone/core/calendar";
import { Diary, type DiaryRow } from "@/components/Diary";
import { AppointmentSheet } from "@/components/AppointmentSheet";

export const metadata = { title: "Client appointments" };

/** This client's diary — the same component the whole-register diary uses. */
export default async function ClientAppointments({
  params,
  searchParams,
}: PageProps<"/clients/[id]/appointments">) {
  const { id } = await params;

  const [{ appointments, owners, client, cycles, bodyZone }, actor] = await Promise.all([
    api<Data<ClientsService["appointments"]>>(
      `/clients/${id}/appointments`,
    ),
    currentActor(),
  ]);

  const now = new Date();
  const zone = safeZone(actor.timeZone, safeZone(bodyZone, DEFAULT_ZONE));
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
    clientId: null,
    clientName: null,
    cycleId: a.cycle?.id ?? null,
    cycleReference: a.cycle?.reference ?? null,
    via: a.link?.name ?? null,
    cancelReason: a.cancelReason,
  }));

  const booking = {
    organizations: client ? [client] : [],
    cycles: cycles.map((c) => ({ id: c.id, name: c.reference, organizationId: c.organizationId })),
    owners,
    defaultOrganizationId: id,
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <AppointmentSheet
          {...booking}
          defaultDate={tomorrowIn(zone, now)}
          zone={zone}
        />
      </div>

      <Diary
        rows={rows}
        owners={owners}
        now={now}
        zone={zone}
        showClient={false}
        booking={booking}
        {...diaryParams(await searchParams)}
      />
    </div>
  );
}
