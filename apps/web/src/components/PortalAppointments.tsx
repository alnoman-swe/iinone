"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { CalendarPlus, Clock, MapPin, User } from "@/components/icons";

import { clientCancelAppointment, clientRescheduleAppointment } from "@/app/booking-actions";
import { dayKeyIn, detectZone, formatIn, timeIn } from "@iinone/core/timezone";
import { LocalTime } from "@/components/LocalTime";
import { useToast } from "@/components/Toast";
import { STATUS_PEN, Tag, Spinner } from "@/components/ui";

export type PortalAppointment = {
  id: string;
  title: string;
  kindLabel: string;
  statusLabel: string;
  status: string;
  startIso: string;
  zone: string;
  fallback: string;
  /** The date tile, rendered on the server in the booking's own zone. */
  tile: { day: string; month: string; weekday: string };
  durationMins: number;
  ownerName: string | null;
  location: string;
  notes: string;
  /** Free times to move to; null when the meeting was arranged by hand. */
  slots: string[] | null;
};

const noop = () => () => {};

/** iCalendar text values escape these four. */
const icsText = (s: string) => s.replace(/([\\,;])/g, "\\$1").replace(/\n/g, "\\n");
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function icsHref(a: PortalAppointment) {
  const start = new Date(a.startIso);
  const end = new Date(start.getTime() + a.durationMins * 60_000);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//IINONE//Client portal//EN",
    "BEGIN:VEVENT",
    `UID:${a.id}@iinone`,
    `DTSTAMP:${icsTime(new Date())}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsText(a.title)}`,
    a.location && `LOCATION:${icsText(a.location)}`,
    a.ownerName && `DESCRIPTION:${icsText(`With ${a.ownerName}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}

/**
 * One upcoming meeting, managed where it is shown: move it to another free
 * time, cancel it, or put it in your own calendar. Nothing here leaves the portal.
 */
export function AppointmentCard({ appt: a }: { appt: PortalAppointment }) {
  const [mode, setMode] = useState<"idle" | "move" | "cancel">("idle");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();

  const act = (fn: () => Promise<{ error?: string }>, done: string) =>
    start(async () => {
      setError(null);
      const result = await fn();
      if (result.error) setError(result.error);
      else {
        setMode("idle");
        notify(done);
      }
    });

  return (
    <li className="px-6 py-5">
      <div className="flex gap-4">
        <div className="flex w-14 shrink-0 flex-col items-center rounded-xl border border-outline-variant bg-surface-container-low py-2 text-center">
          <span className="text-[0.6875rem] font-semibold text-primary">{a.tile.month}</span>
          <span className="num font-display text-xl font-semibold leading-tight">{a.tile.day}</span>
          <span className="text-[0.6875rem] text-muted">{a.tile.weekday}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{a.title || a.kindLabel}</h3>
            <Tag pen={STATUS_PEN[a.status] ?? "muted"}>{a.statusLabel}</Tag>
          </div>
          <dl className="mt-1.5 space-y-1 text-xs text-muted">
            <div className="flex items-center gap-1.5">
              <Clock size={13} aria-hidden />
              <LocalTime iso={a.startIso} zone={a.zone} fallback={a.fallback} />
              <span>, {a.durationMins} min</span>
            </div>
            {a.ownerName && (
              <div className="flex items-center gap-1.5">
                <User size={13} aria-hidden />
                With {a.ownerName}
              </div>
            )}
            {a.location && (
              <div className="flex items-center gap-1.5">
                <MapPin size={13} aria-hidden />
                {/^https?:\/\//.test(a.location) ? (
                  <a href={a.location} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                    Join online
                  </a>
                ) : (
                  a.location
                )}
              </div>
            )}
          </dl>
          {a.notes && <p className="mt-2 max-w-prose text-xs leading-relaxed">{a.notes}</p>}

          {mode === "idle" && (
            <div className="mt-3 flex flex-wrap gap-2">
              {a.slots && (
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode("move")}>
                  Reschedule
                </button>
              )}
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode("cancel")}>
                Cancel
              </button>
              <a href={icsHref(a)} download={`${a.title || "appointment"}.ics`} className="btn btn-quiet btn-sm">
                <CalendarPlus size={14} aria-hidden />
                Add to calendar
              </a>
            </div>
          )}

          {mode === "move" && a.slots && (
            <Reschedule
              slots={a.slots}
              zone={a.zone}
              pending={pending}
              onCancel={() => setMode("idle")}
              onPick={(iso) => act(() => clientRescheduleAppointment(a.id, iso), "Appointment moved. A new confirmation is on its way.")}
            />
          )}

          {mode === "cancel" && (
            <form
              className="toast-in mt-4 space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4"
              onSubmit={(e) => {
                e.preventDefault();
                const reason = String(new FormData(e.currentTarget).get("reason") ?? "");
                act(() => clientCancelAppointment(a.id, reason), "Appointment cancelled.");
              }}
            >
              <label className="label" htmlFor={`reason-${a.id}`}>
                Reason <span className="font-normal text-muted">(optional, helps us rebook you)</span>
              </label>
              <input id={`reason-${a.id}`} name="reason" className="input" maxLength={500} />
              <div className="flex gap-2">
                <button type="submit" className="btn btn-danger btn-sm" disabled={pending} aria-busy={pending}>
                  {pending && <Spinner />}
                  {pending ? "Cancelling…" : "Cancel appointment"}
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode("idle")}>
                  Keep it
                </button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-2 text-xs font-medium text-pen-red">
              {error}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

/** Day chips, then times — in the reader's own clock. */
function Reschedule({
  slots,
  zone: fallbackZone,
  pending,
  onPick,
  onCancel,
}: {
  slots: string[];
  zone: string;
  pending: boolean;
  onPick: (iso: string) => void;
  onCancel: () => void;
}) {
  const zone = useSyncExternalStore(noop, detectZone, () => fallbackZone);
  const days = useMemo(() => {
    const out: { key: string; label: string; slots: string[] }[] = [];
    for (const iso of slots) {
      const at = new Date(iso);
      const key = dayKeyIn(zone, at);
      const last = out.at(-1);
      if (last?.key === key) last.slots.push(iso);
      else out.push({ key, label: formatIn(zone, at, { weekday: "short", day: "2-digit", month: "short" }), slots: [iso] });
    }
    return out;
  }, [slots, zone]);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const day = days.find((d) => d.key === dayKey) ?? days[0];

  return (
    <div className="toast-in mt-4 rounded-xl border border-outline-variant bg-surface-container-low p-4">
      <p className="text-sm font-semibold">Choose a new time</p>
      <p className="mt-0.5 text-xs text-muted">Shown in {zone.replace(/_/g, " ")}</p>

      {days.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No other times are free right now. Contact us and we will move it by hand.</p>
      ) : (
        <>
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {days.map((d) => (
              <button
                key={d.key}
                type="button"
                aria-pressed={day?.key === d.key}
                onClick={() => {
                  setDayKey(d.key);
                  setPicked(null);
                }}
                className="shrink-0 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium aria-pressed:border-primary aria-pressed:bg-primary-wash aria-pressed:text-primary"
              >
                {d.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label={`Times on ${day?.label}`} className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {day?.slots.map((iso) => (
              <button
                key={iso}
                type="button"
                aria-pressed={picked === iso}
                onClick={() => setPicked(iso)}
                className="num rounded-lg border border-outline-variant bg-surface-container py-1.5 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary"
              >
                {timeIn(zone, new Date(iso))}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="mt-4 flex gap-2">
        <button type="button" className="btn btn-sm" disabled={!picked || pending} onClick={() => picked && onPick(picked)}>
          {pending ? "Moving…" : "Move appointment"}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={onCancel}>
          Keep current time
        </button>
      </div>
    </div>
  );
}
