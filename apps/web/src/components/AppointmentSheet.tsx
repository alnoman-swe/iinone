"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { CalendarPlus, PencilSimple, X } from "@/components/icons";

import { createAppointment, updateAppointment } from "@/app/booking-actions";
import { APPOINTMENT_KINDS } from "@iinone/core/domain";
import type { ActionResult } from "@/lib/action-result";
import { Callout, Spinner, Req } from "@/components/ui";
import { useToast } from "@/components/Toast";

export type ApptDraft = {
  id: string;
  kind: string;
  title: string;
  start: string;
  /*
    `YYYY-MM-DD` and `HH:MM` as read in the zone this member of staff keeps,
    computed on the server. Splitting the instant in the browser instead would
    show them the meeting in whatever zone their machine is set to, and then
    save that reading back as if it were the office's.
  */
  dateValue: string;
  timeValue: string;
  durationMins: number;
  location: string;
  notes: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  ownerId: string | null;
};

type Option = { id: string; name: string };

/**
 * Booking or amending one meeting by hand — the phone-call path, next to the
 * self-service link. Same side sheet the board uses for a lead, so a record
 * always opens beside what you were reading rather than replacing it.
 */
export function AppointmentSheet({
  appointment,
  organizations = [],
  cycles = [],
  owners = [],
  defaultOrganizationId,
  defaultCycleId,
  defaultDate,
  defaultTime,
  zone,
  trigger,
  openedFrom,
}: {
  appointment?: ApptDraft;
  organizations?: Option[];
  cycles?: (Option & { organizationId: string })[];
  owners?: Option[];
  defaultOrganizationId?: string;
  defaultCycleId?: string;
  /** Tomorrow, in the zone this member of staff keeps. */
  defaultDate?: string;
  /** `HH:MM` in `zone` — the slot clicked on the calendar. */
  defaultTime?: string;
  /** Named on the form, because "14:30" is meaningless without it. */
  zone: string;
  trigger?: "btn" | "btn btn-quiet" | "btn btn-quiet btn-sm";
  /** Opened by the calendar rather than a button: no trigger, open at once, and told when it shuts. */
  openedFrom?: { onClose: () => void };
}) {
  const [open, setOpen] = useState(Boolean(openedFrom));
  // Several sheets can sit on one page (one per diary row), so ids are prefixed.
  const uid = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const editing = Boolean(appointment);
  const { notify } = useToast();

  // Closing happens inside the action rather than in an effect watching its
  // result: an effect would re-render the sheet once more just to hide it.
  const [state, action, pending] = useActionState(
    async (prev: ActionResult | null, formData: FormData) => {
      const result = appointment
        ? await updateAppointment(appointment.id, prev, formData)
        : await createAppointment(prev, formData);
      if (!result.error) {
        setOpen(false);
        notify(appointment ? "Appointment updated" : "Appointment booked");
      }
      return result;
    },
    null as ActionResult | null,
  );

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const [orgId, setOrgId] = useState(defaultOrganizationId ?? "");
  const when = {
    date: appointment?.dateValue ?? defaultDate ?? "",
    time: appointment?.timeValue ?? defaultTime ?? "10:00",
  };

  return (
    <>
      {!openedFrom && (
        <button className={trigger ?? "btn"} type="button" onClick={() => setOpen(true)}>
          {editing ? <PencilSimple size={14} aria-hidden /> : <CalendarPlus size={16} aria-hidden />}
          {editing ? "Edit" : "Book an appointment"}
        </button>
      )}

      <dialog
        ref={ref}
        onClose={() => {
          setOpen(false);
          openedFrom?.onClose();
        }}
        className="sheet"
        aria-labelledby={`${uid}-title-h`}
      >
        <form action={action} className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Diary</p>
              <h2 id={`${uid}-title-h`} className="mt-0.5 text-xl font-semibold tracking-tight">
                {editing ? "Amend this appointment" : "New appointment"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {state?.error && <Callout tone="danger">{state.error}</Callout>}

            <div className="grid grid-cols-[1fr_9rem] gap-3">
              <div>
                <label className="label" htmlFor={`${uid}-title`}>
                  What is it
                </label>
                <input
                  id={`${uid}-title`}
                  name="title"
                  className="input"
                  defaultValue={appointment?.title}
                  placeholder="Scoping call with the quality manager"
                />
              </div>
              <div>
                <label className="label" htmlFor={`${uid}-kind`}>
                  Kind
                </label>
                <select id={`${uid}-kind`} name="kind" className="input" defaultValue={appointment?.kind ?? "MEETING"}>
                  {Object.entries(APPOINTMENT_KINDS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label" htmlFor={`${uid}-date`}>
                  Date
                  <Req />
                </label>
                <input id={`${uid}-date`} name="date" type="date" className="input" defaultValue={when.date} required />
              </div>
              <div>
                <label className="label" htmlFor={`${uid}-time`}>
                  Start ({zone.split("/").pop()?.replace(/_/g, " ")})
                  <Req />
                </label>
                <input id={`${uid}-time`} name="time" type="time" className="input" defaultValue={when.time} required />
              </div>
              <div>
                <label className="label" htmlFor={`${uid}-durationMins`}>
                  Minutes
                </label>
                <input
                  id={`${uid}-durationMins`}
                  name="durationMins"
                  type="number"
                  min={5}
                  step={5}
                  className="input"
                  defaultValue={appointment?.durationMins ?? 30}
                />
              </div>
            </div>

            {!editing && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor={`${uid}-organizationId`}>
                    Client
                  </label>
                  <select
                    id={`${uid}-organizationId`}
                    name="organizationId"
                    className="input"
                    value={orgId}
                    onChange={(e) => setOrgId(e.currentTarget.value)}
                  >
                    <option value="">Not a client yet</option>
                    {organizations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-cycleId`}>
                    Against certification
                  </label>
                  <select
                    id={`${uid}-cycleId`}
                    name="cycleId"
                    className="input"
                    defaultValue={defaultCycleId ?? ""}
                    disabled={!orgId}
                    aria-describedby={`${uid}-cycle-help`}
                  >
                    <option value="">None</option>
                    {cycles
                      .filter((c) => c.organizationId === orgId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <p id={`${uid}-cycle-help`} className="help mt-1">
                    {orgId ? "Optional. Ties the meeting to one file." : "Choose a client first to attach a certification."}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor={`${uid}-ownerId`}>
                  Who is taking it
                </label>
                <select id={`${uid}-ownerId`} name="ownerId" className="input" defaultValue={appointment?.ownerId ?? ""}>
                  <option value="">Unassigned</option>
                  {owners.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor={`${uid}-location`}>
                  Where
                </label>
                <input
                  id={`${uid}-location`}
                  name="location"
                  className="input"
                  defaultValue={appointment?.location}
                  placeholder="Video call, or a site address"
                />
              </div>
            </div>

            <fieldset className="rounded-xl border border-outline-variant px-4 py-3.5">
              <legend className="eyebrow px-1">Who we are meeting</legend>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor={`${uid}-contactName`}>
                    Name
                  </label>
                  <input
                    id={`${uid}-contactName`}
                    name="contactName"
                    className="input input-dense"
                    defaultValue={appointment?.contactName}
                  />
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-contactPhone`}>
                    Phone
                  </label>
                  <input
                    id={`${uid}-contactPhone`}
                    name="contactPhone"
                    className="input input-dense"
                    defaultValue={appointment?.contactPhone}
                  />
                </div>
              </div>
              <div className="mt-3">
                <label className="label" htmlFor={`${uid}-contactEmail`}>
                  Email
                </label>
                <input
                  id={`${uid}-contactEmail`}
                  name="contactEmail"
                  type="email"
                  className="input input-dense"
                  defaultValue={appointment?.contactEmail}
                />
              </div>
            </fieldset>

            <div>
              <label className="label" htmlFor={`${uid}-notes`}>
                Notes
              </label>
              <textarea id={`${uid}-notes`} name="notes" className="input" defaultValue={appointment?.notes} />
            </div>

            {!editing && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" name="notify" defaultChecked className="accent-primary" />
                Email a confirmation to the contact
              </label>
            )}
          </div>

          <footer className="flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
            <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
              {pending && <Spinner />}
              {pending ? "Saving…" : editing ? "Save changes" : "Book it"}
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
