import { prisma } from "@/lib/db";
import { bookingUrl, enquiryUrl } from "@/lib/routes";
import { diaryLabels, editValues, tomorrowIn } from "@/lib/booking-server";
import { bodyZone, displayZone } from "@/lib/timezone-server";
import { bodySlug } from "@/lib/settings-server";
import { dayKeyIn, zoneLabel } from "@/lib/timezone";
import { Diary, type DiaryRow } from "@/components/Diary";
import { AppointmentSheet } from "@/components/AppointmentSheet";
import { BookingLinks, type LinkRow } from "@/components/BookingLinks";
import { CopyLink } from "@/components/CopyLink";
import { PageHeader, Stat, StatRow } from "@/components/ui";

export const metadata = { title: "Diary" };

/**
 * The diary, and the links that fill it.
 *
 * Two ways in, on one screen on purpose: what the team booked by hand and what
 * clients booked themselves are the same diary, and a certification body that
 * cannot see both in one place ends up double-booking an auditor.
 */
export default async function AppointmentsPage() {
  const slug = await bodySlug();
  const [appointments, links, users] = await Promise.all([
    prisma.appointment.findMany({
      orderBy: { start: "asc" },
      take: 300,
      include: {
        owner: { select: { id: true, name: true } },
        organization: { select: { id: true, name: true } },
        cycle: { select: { id: true, reference: true } },
        link: { select: { name: true } },
      },
    }),
    prisma.bookingLink.findMany({
      orderBy: { createdAt: "asc" },
      include: { owner: { select: { name: true } }, _count: { select: { appointments: true } } },
    }),
    prisma.user.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
  ]);

  const now = new Date();
  const [zone, officeZone] = await Promise.all([displayZone(), bodyZone()]);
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
    clientId: a.organization?.id ?? null,
    clientName: a.organization?.name ?? null,
    cycleId: a.cycle?.id ?? null,
    cycleReference: a.cycle?.reference ?? null,
    via: a.link?.name ?? null,
    cancelReason: a.cancelReason,
  }));

  const live = rows.filter((r) => ["REQUESTED", "CONFIRMED"].includes(r.status));
  const upcoming = live.filter((r) => new Date(r.start) >= now);
  const today = upcoming.filter((r) => new Date(r.start).toDateString() === now.toDateString());
  const awaiting = rows.filter((r) => r.status === "REQUESTED").length;
  const week = upcoming.filter(
    (r) => new Date(r.start).getTime() < now.getTime() + 7 * 86_400_000,
  ).length;

  const linkRows: LinkRow[] = links.map((l) => ({
    id: l.id,
    slug: l.slug,
    name: l.name,
    purpose: l.purpose,
    kind: l.kind,
    durationMins: l.durationMins,
    ownerId: l.ownerId,
    ownerName: l.owner?.name ?? null,
    availability: l.availability,
    noticeHours: l.noticeHours,
    horizonDays: l.horizonDays,
    location: l.location,
    timeZone: l.timeZone,
    createsLead: l.createsLead,
    active: l.active,
    booked: l._count.appointments,
    url: bookingUrl(slug, l.slug),
  }));

  // The diary is kept by the people who hold audits and sell them.
  const owners = users
    .filter((u) => !u.roles.split(",").every((r) => r.trim() === "CLIENT"))
    .map((u) => ({ id: u.id, name: u.name }));

  const [organizations, cycles] = await Promise.all([
    prisma.organization.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.certificationCycle.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true, organizationId: true },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Diary"
        title={`${upcoming.length} appointment${upcoming.length === 1 ? "" : "s"} ahead`}
        lead={`Everything the team booked and everything clients booked themselves, on one diary, in ${zoneLabel(zone)}. Cancelled appointments stay on the record rather than disappearing from it.`}
        actions={
          <AppointmentSheet
            organizations={organizations}
            cycles={cycles.map((c) => ({ id: c.id, name: c.reference, organizationId: c.organizationId }))}
            owners={owners}
            defaultDate={tomorrowIn(zone, now)}
            zone={zone}
          />
        }
      />

      <StatRow>
        <Stat label="Today" value={String(today.length)} note="Still to hold" />
        <Stat label="Next seven days" value={String(week)} note="Confirmed and requested" />
        <Stat
          label="Awaiting confirmation"
          value={String(awaiting)}
          note="Requested by a client"
          tone={awaiting > 0 ? "alert" : undefined}
        />
        <Stat
          label="Live links"
          value={String(linkRows.filter((l) => l.active).length)}
          note={`${linkRows.reduce((n, l) => n + l.booked, 0)} bookings taken`}
        />
      </StatRow>

      <BookingLinks links={linkRows} owners={owners} bodyZone={officeZone} />

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Your new-lead link</h2>
          <span className="stamp">Public enquiry form</span>
        </div>
        <div className="space-y-3 px-6 pb-6 pt-1">
          <p className="max-w-prose text-sm leading-relaxed text-muted">
            One stable address for every channel. An enquiry opens a lead in the first column of the
            sales board, so nothing waits in a mailbox. Add <code className="num">?src=</code> to say
            where you shared it — the tag lands on the lead as its source.
          </p>
          <CopyLink url={enquiryUrl(slug)} label="On your website" />
          <CopyLink url={enquiryUrl(slug, "email signature")} label="In an email signature" />
          <CopyLink url={enquiryUrl(slug, "linkedin")} label="On LinkedIn" />
        </div>
      </section>

      <Diary rows={rows} owners={owners} now={now} todayKey={dayKeyIn(zone, now)} zone={zone} />
    </div>
  );
}
