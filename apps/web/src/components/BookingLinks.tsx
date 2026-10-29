"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { LinkSimple, Plus, Power, Trash, X } from "@/components/icons";

import { deleteBookingLink, saveBookingLink, toggleBookingLink } from "@/app/booking-actions";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import { DAY_NAMES, describeWindows, parseWindows, type Window } from "@iinone/core/booking";
import { zoneOffsetLabel, zoneOptions } from "@iinone/core/timezone";
import { CopyLink } from "@/components/CopyLink";
import { useToast } from "@/components/Toast";
import type { ActionResult } from "@/lib/action-result";
import { Callout, Empty, Tag } from "@/components/ui";

export type LinkRow = {
  id: string;
  slug: string;
  name: string;
  purpose: string;
  kind: string;
  durationMins: number;
  ownerId: string | null;
  ownerName: string | null;
  availability: string;
  noticeHours: number;
  horizonDays: number;
  location: string;
  timeZone: string;
  createsLead: boolean;
  active: boolean;
  booked: number;
  url: string;
};

const BLANK: Window[] = [
  { day: 2, from: "10:00", to: "12:30" },
  { day: 4, from: "14:00", to: "17:00" },
];

/**
 * The links a certification body hands out.
 *
 * A link is configuration with a public face, so the editor shows the URL and
 * the weekly pattern side by side: what you are about to paste into an email,
 * and what it will offer whoever clicks it.
 */
export function BookingLinks({
  links,
  owners,
  bodyZone,
}: {
  links: LinkRow[];
  owners: { id: string; name: string }[];
  /** What a link's blank zone inherits, so the editor can name it. */
  bodyZone: string;
}) {
  const [editing, setEditing] = useState<LinkRow | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const { confirm } = useToast();

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Booking links</h2>
        <button className="btn btn-quiet btn-sm" type="button" onClick={() => setEditing("new")}>
          <Plus size={14} aria-hidden />
          New link
        </button>
      </div>

      {error && (
        <div className="px-6 pb-3">
          <Callout tone="danger">{error}</Callout>
        </div>
      )}

      {links.length === 0 ? (
        <Empty>
          No booking links yet. Create one, share the URL, and clients pick a time from the hours you
          actually keep — no email tennis, and no double bookings.
        </Empty>
      ) : (
        <ul className="border-t border-outline-variant">
          {links.map((l) => (
            <li key={l.id} className="border-b border-outline-variant px-6 py-4 last:border-b-0">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{l.name}</span>
                    <Tag pen={l.active ? "green" : "muted"}>{l.active ? "Live" : "Off"}</Tag>
                    <span className="stamp">
                      {APPOINTMENT_KINDS[l.kind as keyof typeof APPOINTMENT_KINDS]} · {l.durationMins} min
                      {l.ownerName ? ` · ${l.ownerName}` : " · anyone"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {describeWindows(parseWindows(l.availability))}
                    <span className="ml-1.5 text-faint">
                      {(l.timeZone || bodyZone).replace(/_/g, " ")}
                    </span>
                  </p>
                  <p className="stamp mt-1">
                    {l.booked} booked · {l.noticeHours}h notice · {l.horizonDays} days ahead
                    {l.createsLead ? " · opens a lead" : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button className="btn btn-quiet btn-sm" type="button" onClick={() => setEditing(l)}>
                    Edit
                  </button>
                  <button
                    className={`btn btn-sm ${l.active ? "btn-danger" : "btn-quiet"}`}
                    type="button"
                    onClick={async () => {
                      /* Switching a link off closes every URL already pasted
                         into an email, so it names the consequence and asks
                         first. Switching on breaks nothing, so it just runs. */
                      if (
                        l.active &&
                        !(await confirm(
                          `Stop “${l.name}” taking bookings? Anyone holding /book/${l.slug} will see a closed page until you switch it back on.`,
                          { tone: "danger", confirmLabel: "Stop" },
                        ))
                      )
                        return;
                      start(() => void toggleBookingLink(l.id));
                    }}
                  >
                    <Power size={14} aria-hidden />
                    {l.active ? "Stop taking bookings" : "Start taking bookings"}
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    type="button"
                    onClick={async () => {
                      if (
                        !(await confirm(`Delete “${l.name}”? Anyone holding its link will see a closed page.`, {
                          tone: "danger",
                          confirmLabel: "Delete",
                        }))
                      )
                        return;
                      start(async () => {
                        const res = await deleteBookingLink(l.id);
                        setError(res && "error" in res ? (res.error ?? null) : null);
                      });
                    }}
                  >
                    <Trash size={14} aria-hidden />
                    <span className="sr-only">Delete</span>
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <CopyLink url={l.url} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <LinkEditor
          link={editing === "new" ? null : editing}
          owners={owners}
          bodyZone={bodyZone}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function LinkEditor({
  link,
  owners,
  bodyZone,
  onClose,
}: {
  link: LinkRow | null;
  owners: { id: string; name: string }[];
  bodyZone: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [windows, setWindows] = useState<Window[]>(
    link ? parseWindows(link.availability) : BLANK,
  );

  // Same as the appointment sheet: the dialog closes from inside the action,
  // not from an effect watching what the action returned.
  const [state, action, pending] = useActionState(
    async (prev: ActionResult | null, formData: FormData) => {
      const result = await saveBookingLink(link?.id ?? null, prev, formData);
      if (!result.error) onClose();
      return result;
    },
    null as ActionResult | null,
  );

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const setWindow = (i: number, patch: Partial<Window>) =>
    setWindows((ws) => ws.map((w, n) => (n === i ? { ...w, ...patch } : w)));

  return (
    <dialog ref={ref} onClose={onClose} className="sheet" aria-labelledby="link-sheet-title">
      <form action={action} className="flex h-full flex-col">
        <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Shareable</p>
            <h2 id="link-sheet-title" className="mt-0.5 text-xl font-semibold tracking-tight">
              {link ? link.name : "New booking link"}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              The URL is minted from the name once and never changes, so a printed card keeps working.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
          >
            <X size={18} aria-hidden />
            <span className="sr-only">Close</span>
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {state?.error && <Callout tone="danger">{state.error}</Callout>}

          {link && (
            <div className="rounded-xl border border-outline-variant bg-charcoal-25 px-4 py-3.5">
              <CopyLink url={link.url} label="Share this" />
            </div>
          )}

          <div>
            <label className="label" htmlFor="name">
              Name
            </label>
            <input
              id="name"
              name="name"
              className="input"
              defaultValue={link?.name}
              placeholder="Book a discovery call"
              required
              autoFocus
            />
          </div>

          <div>
            <label className="label" htmlFor="purpose">
              What the client reads
            </label>
            <textarea
              id="purpose"
              name="purpose"
              className="input"
              defaultValue={link?.purpose}
              placeholder="Thirty minutes to talk through which standard fits, what an audit involves, and roughly what it costs."
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label" htmlFor="kind">
                Kind
              </label>
              <select id="kind" name="kind" className="input" defaultValue={link?.kind ?? "CALL"}>
                {Object.entries(APPOINTMENT_KINDS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="durationMins">
                Minutes
              </label>
              <input
                id="durationMins"
                name="durationMins"
                type="number"
                min={5}
                step={5}
                className="input"
                defaultValue={link?.durationMins ?? 30}
              />
            </div>
            <div>
              <label className="label" htmlFor="ownerId">
                With
              </label>
              <select id="ownerId" name="ownerId" className="input" defaultValue={link?.ownerId ?? ""}>
                <option value="">Anyone free</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="location">
              Where
            </label>
            <input
              id="location"
              name="location"
              className="input"
              defaultValue={link?.location}
              placeholder="Google Meet — we send the joining link"
            />
          </div>

          <fieldset className="rounded-xl border border-outline-variant px-4 py-3.5">
            <legend className="eyebrow px-1">Hours you will take bookings</legend>
            <p className="help mb-3">
              A weekly pattern, not a calendar. Slots are cut from these windows and anything already
              booked disappears from them. Whoever books sees these hours converted into their own
              timezone.
            </p>

            <div className="mb-4">
              <label className="label" htmlFor="timeZone">
                These hours are kept in
              </label>
              <select
                id="timeZone"
                name="timeZone"
                className="input input-dense"
                defaultValue={link?.timeZone ?? ""}
              >
                <option value="">
                  {`The certification body's timezone — ${bodyZone.replace(/_/g, " ")}`}
                </option>
                {zoneOptions().map((z) => (
                  <option key={z} value={z}>
                    {`${z.replace(/_/g, " ")} (${zoneOffsetLabel(z)})`}
                  </option>
                ))}
              </select>
              <p className="help mt-1">
                Set this only for a link run out of another office.
              </p>
            </div>

            <div className="space-y-2">
              {windows.map((w, i) => (
                <div key={i} className="grid grid-cols-[1fr_6rem_6rem_2.25rem] items-center gap-2">
                  <select
                    name="windowDay"
                    className="input input-dense"
                    value={w.day}
                    onChange={(e) => setWindow(i, { day: Number(e.currentTarget.value) })}
                    aria-label="Day"
                  >
                    {DAY_NAMES.map((d, n) => (
                      <option key={d} value={n}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input
                    name="windowFrom"
                    type="time"
                    className="input input-dense"
                    value={w.from}
                    onChange={(e) => setWindow(i, { from: e.currentTarget.value })}
                    aria-label="From"
                  />
                  <input
                    name="windowTo"
                    type="time"
                    className="input input-dense"
                    value={w.to}
                    onChange={(e) => setWindow(i, { to: e.currentTarget.value })}
                    aria-label="To"
                  />
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => setWindows((ws) => ws.filter((_, n) => n !== i))}
                  >
                    <X size={14} aria-hidden />
                    <span className="sr-only">Remove this window</span>
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn btn-quiet btn-sm mt-3"
              onClick={() => setWindows((ws) => [...ws, { day: 1, from: "09:00", to: "17:00" }])}
            >
              <Plus size={14} aria-hidden />
              Add a window
            </button>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="noticeHours">
                Least notice (hours)
              </label>
              <input
                id="noticeHours"
                name="noticeHours"
                type="number"
                min={0}
                className="input"
                defaultValue={link?.noticeHours ?? 24}
              />
            </div>
            <div>
              <label className="label" htmlFor="horizonDays">
                Offer how far ahead (days)
              </label>
              <input
                id="horizonDays"
                name="horizonDays"
                type="number"
                min={1}
                max={120}
                className="input"
                defaultValue={link?.horizonDays ?? 21}
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="createsLead"
              defaultChecked={link?.createsLead ?? true}
              className="mt-0.5 accent-primary"
            />
            <span>
              Open a lead when somebody we do not know books
              <span className="block text-xs text-muted">
                Lands in the first column of the sales board. Leave off for links only shared with
                existing clients.
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="active"
              defaultChecked={link?.active ?? true}
              className="accent-primary"
            />
            Taking bookings
          </label>
        </div>

        <footer className="flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Saving…" : link ? "Save link" : "Create link"}
          </button>
          <button className="btn btn-quiet" type="button" onClick={onClose}>
            Cancel
          </button>
          {link && (
            <span className="stamp ml-auto inline-flex items-center gap-1.5">
              <LinkSimple size={13} aria-hidden />
              /book/{link.slug}
            </span>
          )}
        </footer>
      </form>
    </dialog>
  );
}
