"use client";

import { useActionState, useMemo, useState, useSyncExternalStore } from "react";
import { CalendarDots, Clock, Globe, MapPin, User } from "@/components/icons";

import { bookSlot } from "@/app/booking-actions";
import { SCHEME_NAMES } from "@iinone/core/domain";
import { dayKeyIn, detectZone, formatIn, timeIn, zoneLabel, zoneOptions } from "@iinone/core/timezone";
import type { ActionResult } from "@/lib/action-result";
import { Callout, Spinner, Req } from "@/components/ui";

export type BookingLinkView = {
  body: string;
  slug: string;
  name: string;
  purpose: string;
  durationMins: number;
  ownerName: string | null;
  location: string;
  kindLabel: string;
};

/**
 * The browser's own zone, without a hydration mismatch.
 *
 * `useSyncExternalStore` is the sanctioned way to hold a value the server and
 * the client disagree about: the server snapshot is the certification body's
 * zone, so the first client render matches the HTML exactly, and React then
 * re-renders with what the machine actually reads. The alternative — detecting
 * in an effect and calling setState — is the same thing with a warning attached.
 */
const noop = () => () => {};
function useBrowserZone(serverZone: string) {
  return useSyncExternalStore(noop, detectZone, () => serverZone);
}

/**
 * The public booking flow: pick a day, pick a time, say who you are.
 *
 * Slots arrive as absolute instants and are grouped and labelled *here*, in the
 * zone the person reading is actually in. That matters more than it sounds: a
 * 09:00 call in Dhaka is the evening before in Honolulu, so grouping by the
 * body's calendar day would offer somebody a "Monday" that is their Sunday.
 * Whatever they pick, the instant posted back is the one the server offered.
 */
export function BookingFlow({
  link,
  slots,
  bodyZone,
  prefill,
  cycleId,
  askStandards = true,
}: {
  link: BookingLinkView;
  /** ISO instants, already filtered against the diary. */
  slots: string[];
  /** The zone the office hours are kept in — and the server's rendering. */
  bodyZone: string;
  prefill?: { contactName?: string; contactEmail?: string; company?: string };
  cycleId?: string;
  askStandards?: boolean;
}) {
  const detected = useBrowserZone(bodyZone);
  const [chosen, setChosen] = useState<string | null>(null);
  const zone = chosen ?? detected;

  const [dayKey, setDayKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const [state, action, pending] = useActionState(
    bookSlot.bind(null, link.body, link.slug),
    null as ActionResult | null,
  );

  // Grouped in the reader's zone, so the day headings are their days.
  const days = useMemo(() => {
    const out: { key: string; dayLabel: string; dateLabel: string; slots: string[] }[] = [];
    for (const iso of slots) {
      const at = new Date(iso);
      const key = dayKeyIn(zone, at);
      const last = out.at(-1);
      if (last?.key === key) last.slots.push(iso);
      else
        out.push({
          key,
          dayLabel: formatIn(zone, at, { weekday: "short" }),
          dateLabel: formatIn(zone, at, { day: "2-digit", month: "short" }),
          slots: [iso],
        });
    }
    return out;
  }, [slots, zone]);

  const day = days.find((d) => d.key === dayKey) ?? days[0];
  const pickedLabel = picked
    ? `${formatIn(zone, new Date(picked), { weekday: "long", day: "2-digit", month: "long" })}, ${timeIn(zone, new Date(picked))}`
    : null;

  if (days.length === 0)
    return (
      <Callout tone="warn" title="No times are free at the moment">
        Every slot on this page is taken or the diary is closed. Please email us and we will find a
        time by hand.
      </Callout>
    );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
      {/* What you are booking. Stays put while the right-hand side changes. */}
      <aside className="panel h-fit px-6 py-5">
        <p className="eyebrow">{link.kindLabel}</p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight">{link.name}</h2>
        {link.purpose && <p className="mt-2.5 text-sm leading-relaxed text-muted">{link.purpose}</p>}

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
            <CalendarDots size={15} className="mt-0.5 shrink-0 text-faint" aria-hidden />
            <span className="text-muted">
              {days.length} day{days.length === 1 ? "" : "s"} with space
            </span>
          </div>
        </dl>

        {/* Times are only meaningful with a clock attached, so the clock is
            editable: we guess from the browser, and the visitor can correct it. */}
        <div className="mt-5 border-t border-outline-variant pt-4">
          <label className="label flex items-center gap-1.5" htmlFor="zone">
            <Globe size={13} aria-hidden />
            Times shown in
          </label>
          <select
            id="zone"
            className="input input-dense"
            value={zone}
            onChange={(e) => setChosen(e.currentTarget.value)}
          >
            {zoneOptions().map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
          <p className="help mt-1">{zoneLabel(zone)}</p>
          {zone !== bodyZone && (
            <p className="help mt-1">Our office keeps {zoneLabel(bodyZone)}.</p>
          )}
        </div>

        {pickedLabel && (
          <p className="mt-5 rounded-lg border border-forest-300 bg-secondary-container px-4 py-3 text-sm font-semibold text-on-secondary-container">
            {pickedLabel}
          </p>
        )}
      </aside>

      <div className="space-y-5">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Pick a time</h2>
            <span className="stamp">{zone.replace(/_/g, " ")}</span>
          </div>

          {/* Only days that actually have room — an empty Sunday is noise. */}
          <div className="doc-tabs px-6">
            {days.map((d) => (
              <button
                key={d.key}
                type="button"
                className="doc-tab"
                aria-pressed={day?.key === d.key}
                onClick={() => setDayKey(d.key)}
              >
                <span className="block text-left">
                  {d.dayLabel}
                  <span className="block text-[0.6875rem] font-normal text-muted">{d.dateLabel}</span>
                </span>
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label={`Times on ${day?.dayLabel} ${day?.dateLabel}`}
            className="grid grid-cols-2 gap-2 px-6 py-5 sm:grid-cols-4"
          >
            {day?.slots.map((iso) => (
              <button
                key={iso}
                type="button"
                aria-pressed={picked === iso}
                onClick={() => setPicked(iso)}
                className={`num rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                  picked === iso
                    ? "border-forest-900 bg-primary text-on-primary"
                    : "border-outline-variant bg-surface-container hover:border-charcoal-500"
                }`}
              >
                {timeIn(zone, new Date(iso))}
              </button>
            ))}
          </div>
        </section>

        {picked && (
          <form action={action} className="panel reveal">
            <div className="panel-head">
              <h2 className="panel-title">And who are we meeting?</h2>
            </div>

            <div className="space-y-4 px-6 pb-6 pt-2">
              {state?.error && <Callout tone="danger">{state.error}</Callout>}

              <input type="hidden" name="start" value={picked} />
              {/* The clock they agreed in. Their confirmation is written in it. */}
              <input type="hidden" name="timeZone" value={zone} />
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
                    <Req />
                  </label>
                  <input
                    id="contactName"
                    name="contactName"
                    className="input"
                    defaultValue={prefill?.contactName}
                    required
                    autoComplete="name"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="contactEmail">
                    Email
                    <Req />
                  </label>
                  <input
                    id="contactEmail"
                    name="contactEmail"
                    type="email"
                    className="input"
                    defaultValue={prefill?.contactEmail}
                    required
                    autoComplete="email"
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
                    autoComplete="organization"
                  />
                </div>
                <div>
                  <label className="label" htmlFor="contactPhone">
                    Phone
                  </label>
                  <input
                    id="contactPhone"
                    name="contactPhone"
                    type="tel"
                    className="input"
                    autoComplete="tel"
                  />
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

              <button className="btn btn-lg" type="submit" disabled={pending} aria-busy={pending}>
                {pending && <Spinner />}
                {pending ? "Booking…" : `Confirm ${pickedLabel}`}
              </button>
              <p className="help">
                That is {timeIn(bodyZone, new Date(picked))} for us, in {bodyZone.replace(/_/g, " ")}.
              </p>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
