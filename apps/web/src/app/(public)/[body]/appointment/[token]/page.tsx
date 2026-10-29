import Link from "next/link";
import { CalendarCheck, Clock, MapPin, User } from "@/components/icons";

import { prisma, withBody } from "@/lib/db";
import { bodyBySlug } from "@/lib/public-server";
import { cancelBooking } from "@/app/booking-actions";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import { LocalTime } from "@/components/LocalTime";
import { bodyZone } from "@/lib/timezone-server";
import { dateTimeIn, safeZone } from "@/lib/timezone";
import { Callout } from "@/components/ui";

export const metadata = { title: "Your appointment" };

/**
 * A booker's own handle on one meeting.
 *
 * The token is the authorisation, exactly as on the payment page: 32 bytes in
 * the URL, exposing this appointment and nothing else. It is where booking
 * lands and what the confirmation email links to, so it has to read as a
 * receipt first and a control panel second.
 */
export default async function AppointmentPage({ params }: PageProps<"/[body]/appointment/[token]">) {
  const { body: bodySlug, token } = await params;
  const body = await bodyBySlug(bodySlug);

  return withBody(body.id, async () => {
  const appt = await prisma.appointment.findUnique({
    where: { token },
    include: { owner: { select: { name: true } }, link: { select: { slug: true, name: true } } },
  });

  if (!appt)
    return (
      <div className="mx-auto max-w-lg">
        <Callout tone="warn" title="We cannot find this booking">
          Please check the link in your confirmation email, or contact us and we will look it up.
        </Callout>
      </div>
    );

  /* A form action must resolve to nothing; `cancelBooking` reports refusals to
     callers that can render them, and here there are none to render. */
  async function cancel(formData: FormData) {
    "use server";
    await cancelBooking(body.slug, token, null, formData);
  }

  // The clock they booked in, falling back to ours if it was booked by hand.
  const zone = safeZone(appt.timeZone, await bodyZone());

  const cancelled = appt.status === "CANCELLED";
  const past = appt.start < new Date();
  const kind = APPOINTMENT_KINDS[appt.kind as keyof typeof APPOINTMENT_KINDS] ?? "Appointment";

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="panel px-8 py-8">
        <div className="flex items-start gap-4">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              cancelled ? "bg-surface-container-low text-faint" : "bg-secondary-container text-on-secondary-container"
            }`}
          >
            <CalendarCheck size={20} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="eyebrow">{kind}</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">
              {cancelled ? "This appointment is cancelled" : past ? "This appointment has passed" : "You are booked in"}
            </h1>
            <p className="mt-1 text-sm text-muted">{appt.title}</p>
          </div>
        </div>

        <dl className="mt-7 space-y-3 border-t border-outline-variant pt-5 text-sm">
          <div className="flex items-start gap-3">
            <Clock size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
            <div>
              <div className={cancelled ? "text-muted line-through" : "font-semibold"}>
                <LocalTime
                  iso={appt.start.toISOString()}
                  zone={zone}
                  fallback={dateTimeIn(zone, appt.start)}
                />
              </div>
              <div className="stamp">{appt.durationMins} minutes</div>
            </div>
          </div>
          {appt.owner && (
            <div className="flex items-center gap-3">
              <User size={15} className="shrink-0 text-faint" aria-hidden />
              <span>With {appt.owner.name}</span>
            </div>
          )}
          {appt.location && (
            <div className="flex items-start gap-3">
              <MapPin size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
              <span>{appt.location}</span>
            </div>
          )}
        </dl>

        {cancelled ? (
          <div className="mt-7 space-y-3">
            {appt.cancelReason && <p className="text-sm text-muted">Reason given: {appt.cancelReason}</p>}
            {appt.link && (
              <Link className="btn" href={`/${body.slug}/book/${appt.link.slug}`}>
                Book another time
              </Link>
            )}
          </div>
        ) : (
          !past && (
            <form action={cancel} className="mt-7 border-t border-outline-variant pt-5">
              <label className="label" htmlFor="reason">
                Need to cancel?
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="reason"
                  name="reason"
                  className="input flex-1"
                  placeholder="Tell us why, if you like"
                />
                <button className="btn btn-danger" type="submit">
                  Cancel this appointment
                </button>
              </div>
              {appt.link && (
                <p className="help mt-2">
                  To move it, cancel here and{" "}
                  <Link className="underline" href={`/${body.slug}/book/${appt.link.slug}`}>
                    pick a new time
                  </Link>
                  .
                </p>
              )}
            </form>
          )
        )}
      </div>
    </div>
  );
  });
}
