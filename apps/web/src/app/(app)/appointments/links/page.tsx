import { api, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";
import { bookingUrl, enquiryUrl } from "@iinone/core/routes";
import { BookingLinks, type LinkRow } from "@/components/BookingLinks";
import { CopyLink } from "@/components/CopyLink";
import { BackLink, PageHeader } from "@/components/ui";

export const metadata = { title: "Booking links" };

/**
 * The links that fill the diary, kept off the diary itself so the calendar
 * is the first thing a registrar sees. Set up once, opened rarely.
 */
export default async function BookingLinksPage() {
  const { links, users, slug, officeZone } = await api<Data<AppointmentsService["links"]>>("/booking-links");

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

  const owners = users
    .filter((u) => !u.roles.split(",").every((r) => r.trim() === "CLIENT"))
    .map((u) => ({ id: u.id, name: u.name }));

  const live = linkRows.filter((l) => l.active).length;
  const booked = linkRows.reduce((n, l) => n + l.booked, 0);

  return (
    <div className="space-y-6">
      <BackLink href="/appointments">Diary</BackLink>
      <PageHeader
        eyebrow="Diary"
        title="Booking links"
        lead={`${live} live link${live === 1 ? "" : "s"}, ${booked} booking${booked === 1 ? "" : "s"} taken. Share a link and clients pick their own time; what they book lands straight on the diary.`}
      />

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
    </div>
  );
}
