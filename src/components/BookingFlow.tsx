"use client";

import { useActionState, useState } from "react";
import { CalendarDays, Clock, MapPin, User } from "lucide-react";

import { bookSlot } from "@/app/booking-actions";
import { SCHEME_NAMES } from "@/lib/domain";
import type { ActionResult } from "@/lib/action-result";
import { Callout } from "@/components/ui";

export type SlotDayView = {
  key: string;
  dayLabel: string;
  dateLabel: string;
  slots: { start: string; label: string }[];
};

export type BookingLinkView = {
  slug: string;
  name: string;
  purpose: string;
  durationMins: number;
  ownerName: string | null;
  location: string;
  kindLabel: string;
};

/**
 * The public booking flow: pick a day, pick a time, say who you are.
 *
 * Every label is formatted on the server and passed down as a string. Rendering
 * a Date in the browser would print the *booker's* clock while the certification
 * body keeps its own, so two people would read the same page differently — and
 * React would flag the mismatch on hydration into the bargain. The ISO instant
 * rides along only to be posted back.
 */
export function BookingFlow({
  link,
  days,
  zoneNote,
  prefill,
  cycleId,
  askStandards = true,
}: {
  link: BookingLinkView;
  days: SlotDayView[];
  zoneNote: string;
  prefill?: { contactName?: string; contactEmail?: string; company?: string };
  cycleId?: string;
  askStandards?: boolean;
}) {
  const open = days.filter((d) => d.slots.length > 0);
  const [dayKey, setDayKey] = useState(open[0]?.key ?? "");
  const [picked, setPicked] = useState<{ start: string; label: string } | null>(null);

  const [state, action, pending] = useActionState(
    bookSlot.bind(null, link.slug),
    null as ActionResult | null,
  );

  const day = open.find((d) => d.key === dayKey) ?? open[0];

  if (open.length === 0)
    return (
      <Callout tone="warn" title="No times are free at the moment">
        Every slot on this page is taken or the diary is closed. Please email us and we will find a
        time by hand.
      </Callout>
    );

  return (
    <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
      {/* What you are booking. Stays put while the right-hand side changes. */}
      <aside className="panel h-fit px-6 py-5">
        <p className="eyebrow">{link.kindLabel}</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">{link.name}</h2>
        {link.purpose && (
          <p className="mt-2.5 text-sm leading-relaxed text-muted">{link.purpose}</p>
        )}

        <dl className="mt-5 space-y-2.5 text-sm">
          <div className="flex items-center gap-2.5">
            <Clock size={15} className="shrink-0 text-faint" aria-hidden />
            <span>{link.durationMins} minutes</span>
          </div>
          {link.ownerName && (
            <div className="flex items-center gap-2.5">
              <User size={15} className="shrink-0 text-faint" aria-hidden />
              <span>{link.ownerName}</span>
            </div>
          )}
          {link.location && (
            <div className="flex items-start gap-2.5">
              <MapPin size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
              <span>{link.location}</span>
            </div>
          )}
          <div className="flex items-start gap-2.5">
            <CalendarDays size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
            <span className="text-muted">{zoneNote}</span>
          </div>
        </dl>

        {picked && (
          <p className="mt-5 rounded-lg border border-forest-300 bg-secondary-container px-4 py-3 text-sm font-semibold text-on-secondary-container">
            {picked.label}
          </p>
        )}
      </aside>

      <div className="space-y-5">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Pick a time</h2>
            <span className="stamp">{open.length} days with space</span>
          </div>

          {/* The days that actually have room. Offering an empty Sunday is noise. */}
          <div className="doc-tabs px-6">
            {open.map((d) => (
              <button
                key={d.key}
                type="button"
                className="doc-tab"
                aria-current={day?.key === d.key ? "page" : undefined}
                onClick={() => setDayKey(d.key)}
              >
                <span className="block text-left">
                  {d.dayLabel}
                  <span className="block text-[0.6875rem] font-normal text-muted">{d.dateLabel}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 px-6 py-5 sm:grid-cols-4">
            {day?.slots.map((s) => {
              const on = picked?.start === s.start;
              return (
                <button
                  key={s.start}
                  type="button"
                  onClick={() => setPicked({ start: s.start, label: `${day.dayLabel} ${day.dateLabel}, ${s.label}` })}
                  className={`num rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                    on
                      ? "border-forest-900 bg-primary text-on-primary"
                      : "border-outline-variant bg-surface-container hover:border-charcoal-500"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </section>

        {picked && (
          <form action={action} className="panel reveal">
            <div className="panel-head">
              <h2 className="panel-title">And who are we meeting?</h2>
            </div>

            <div className="space-y-4 px-6 pb-6 pt-2">
              {state?.error && <Callout tone="danger">{state.error}</Callout>}

              <input type="hidden" name="start" value={picked.start} />
              {cycleId && <input type="hidden" name="cycleId" value={cycleId} />}

              {/* Spam trap. A person never sees it; a bot fills every field. */}
              <div aria-hidden className="hidden">
                <label htmlFor="nickname">Leave this empty</label>
                <input id="nickname" name="nickname" tabIndex={-1} autoComplete="off" />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="contactName">
                    Your name
                  </label>
                  <input
                    id="contactName"
                    name="contactName"
                    className="input"
                    defaultValue={prefill?.contactName}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="contactEmail">
                    Email
                  </label>
                  <input
                    id="contactEmail"
                    name="contactEmail"
                    type="email"
                    className="input"
                    defaultValue={prefill?.contactEmail}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="company">
                    Organisation
                  </label>
                  <input
                    id="company"
                    name="company"
                    className="input"
                    defaultValue={prefill?.company}
                    readOnly={Boolean(prefill?.company)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="contactPhone">
                    Phone
                  </label>
                  <input id="contactPhone" name="contactPhone" className="input" />
                </div>
              </div>

              {askStandards && (
                <fieldset>
                  <legend className="label">Which standards are you interested in?</legend>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {Object.entries(SCHEME_NAMES).map(([id, name]) => (
                      <label
                        key={id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-primary/10"
                      >
                        <input type="checkbox" name="standards" value={id} className="accent-primary" />
                        {name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              <div>
                <label className="label" htmlFor="notes">
                  Anything we should read first?
                </label>
                <textarea
                  id="notes"
                  name="notes"
                  className="input"
                  placeholder="Sites, headcount, whether you hold a certificate already"
                />
              </div>

              <button className="btn btn-lg" type="submit" disabled={pending}>
                {pending ? "Booking…" : `Confirm ${picked.label}`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
