import { api, type Data } from "@/lib/api";
import type { AppointmentsService } from "api/appointments/appointments.service";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import { BookingFlow } from "@/components/BookingFlow";
import { Callout } from "@/components/ui";

export async function generateMetadata({ params }: PageProps<"/[body]/book/[slug]">) {
  const { body, slug } = await params;
  const { link } = await api<Data<AppointmentsService["bookingPage"]>>(`/public/${body}/book/${slug}`);
  return { title: link?.name ?? "Book a time" };
}

/**
 * The shared booking page.
 *
 * Reachable by anyone holding the slug — that is the point of it — so it
 * exposes exactly one thing: the times this link is willing to offer. No
 * client list, no diary, no other booking. A slot only becomes a record when
 * `bookSlot` re-derives the same offer and agrees the time is still free.
 */
export default async function BookPage({ params }: PageProps<"/[body]/book/[slug]">) {
  const { body: bodySlug, slug } = await params;
  // The link, the diary it is checked against, and the office clock the offer is written in.
  const { link, slots, zone } = await api<Data<AppointmentsService["bookingPage"]>>(`/public/${bodySlug}/book/${slug}`);

  if (!link || !link.active)
    return (
      <div className="mx-auto max-w-lg">
        <Callout tone="warn" title="This booking page is not available">
          The link may have been withdrawn. Please get in touch and we will arrange a time directly.
        </Callout>
      </div>
    );


  return (
    <div className="space-y-6">
      <header className="max-w-2xl">
        <p className="eyebrow">Book with us</p>
        <h1 className="page-title mt-2">{link.name}</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Choose a time that suits you — the times below are shown in your own timezone, and you can
          change it if we have guessed wrong. You will get a confirmation by email with a link to
          move or cancel it: no account, no password.
        </p>
      </header>

      <BookingFlow
        link={{
          body: bodySlug,
          slug: link.slug,
          name: link.name,
          purpose: link.purpose,
          durationMins: link.durationMins,
          ownerName: link.owner?.name ?? null,
          location: link.location,
          kindLabel: APPOINTMENT_KINDS[link.kind as keyof typeof APPOINTMENT_KINDS] ?? "Appointment",
        }}
        slots={slots}
        bodyZone={zone}
      />
    </div>
  );
}
