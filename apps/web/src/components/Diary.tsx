"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Buildings,
  CalendarX,
  Check,
  Clock,
  LinkSimple,
  MapPin,
  Prohibit,
  User,
} from "@/components/icons";

import { setAppointmentStatus } from "@/app/booking-actions";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES } from "@iinone/core/domain";
import { AppointmentSheet, type ApptDraft } from "@/components/AppointmentSheet";
import { useToast } from "@/components/Toast";
import { Callout, Empty, STATUS_PEN, Tag } from "@/components/ui";

export type DiaryRow = ApptDraft & {
  status: string;
  /*
    Formatted on the server, like the public booking page. A registrar and the
    server must read the same clock, and rendering a Date in the browser would
    quietly print the viewer's timezone instead — and trip hydration doing it.
  */
  timeLabel: string;
  dayKey: string;
  dayLabel: string;
  ownerName: string | null;
  clientId: string | null;
  clientName: string | null;
  cycleId: string | null;
  cycleReference: string | null;
  via: string | null;
  cancelReason: string;
};

type Scope = "UPCOMING" | "TODAY" | "PAST" | "ALL";

const SCOPES: [Scope, string][] = [
  ["UPCOMING", "Upcoming"],
  ["TODAY", "Today"],
  ["PAST", "Past"],
  ["ALL", "Everything"],
];

/**
 * The diary.
 *
 * Filtering happens in the browser rather than through the server: the whole
 * relevant page of appointments is already loaded, and a registrar flicking
 * between "today" and "upcoming" should not wait on a round trip to do it.
 */
export function Diary({
  rows,
  owners,
  now,
  todayKey,
  zone,
  showClient = true,
}: {
  rows: DiaryRow[];
  owners: { id: string; name: string }[];
  /** The server's clock, so "past" means the same thing on both sides. */
  now: Date;
  todayKey: string;
  /** The zone every label on these rows was written in. */
  zone: string;
  showClient?: boolean;
}) {
  const [scope, setScope] = useState<Scope>("UPCOMING");
  const [owner, setOwner] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { confirm } = useToast();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      const at = new Date(r.start);
      const inScope =
        scope === "ALL" ||
        (scope === "TODAY" && r.dayKey === todayKey) ||
        (scope === "UPCOMING" && at.getTime() >= now.getTime()) ||
        (scope === "PAST" && at.getTime() < now.getTime());
      if (!inScope) return false;
      if (owner && r.ownerId !== owner) return false;
      if (!q) return true;
      return [r.title, r.clientName, r.contactName, r.contactEmail, r.location]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });

    list.sort((a, b) =>
      scope === "PAST"
        ? new Date(b.start).getTime() - new Date(a.start).getTime()
        : new Date(a.start).getTime() - new Date(b.start).getTime(),
    );

    // Grouped by day, because that is how a diary is read.
    const days: { key: string; label: string; items: DiaryRow[] }[] = [];
    for (const r of list) {
      const last = days.at(-1);
      if (last?.key === r.dayKey) last.items.push(r);
      else days.push({ key: r.dayKey, label: r.dayLabel, items: [r] });
    }
    return days;
  }, [rows, scope, owner, query, now, todayKey]);

  const move = (id: string, status: string, reason = "") =>
    start(async () => {
      const res = await setAppointmentStatus(id, status, reason);
      setError(res && "error" in res ? (res.error ?? null) : null);
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="doc-tabs flex-1 border-b-0">
          {SCOPES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="doc-tab"
              aria-pressed={scope === id}
              onClick={() => setScope(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          className="input input-dense w-44"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          aria-label="Search appointments"
        />
        <span className="stamp hidden shrink-0 sm:inline">{zone.replace(/_/g, " ")}</span>
        <select
          className="input input-dense w-44"
          value={owner}
          onChange={(e) => setOwner(e.currentTarget.value)}
          aria-label="Filter by who is taking it"
        >
          <option value="">Anyone</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>

      {error && <Callout tone="danger">{error}</Callout>}

      {visible.length === 0 ? (
        <section className="panel">
          <Empty>
            Nothing in the diary for this filter. Book one by hand, or share a booking link and let
            clients pick their own time.
          </Empty>
        </section>
      ) : (
        <div className={`space-y-4 ${pending ? "opacity-60" : ""}`}>
          {visible.map(({ key, label, items }) => (
            <section key={key} className="panel">
              <div className="panel-head">
                <h2 className="panel-title">{label}</h2>
                <span className="stamp">
                  {items.length} appointment{items.length === 1 ? "" : "s"}
                </span>
              </div>

              <ul>
                {items.map((r) => {
                  const done = ["CANCELLED", "COMPLETED", "NO_SHOW"].includes(r.status);
                  return (
                    <li
                      key={r.id}
                      className="grid grid-cols-[5.5rem_1fr] gap-4 border-t border-outline-variant px-6 py-4"
                    >
                      {/* The time rail. Reading down it is the whole point of a diary. */}
                      <div className="pt-0.5">
                        <div className={`num text-lg font-semibold ${done ? "text-faint line-through" : ""}`}>
                          {r.timeLabel}
                        </div>
                        <div className="stamp">{r.durationMins} min</div>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">
                            {r.title || APPOINTMENT_KINDS[r.kind as keyof typeof APPOINTMENT_KINDS]}
                          </span>
                          <Tag pen={STATUS_PEN[r.status] ?? "muted"}>
                            {APPOINTMENT_STATUSES[r.status as keyof typeof APPOINTMENT_STATUSES] ?? r.status}
                          </Tag>
                          {r.via && (
                            <span className="stamp inline-flex items-center gap-1">
                              <LinkSimple size={12} aria-hidden />
                              {r.via}
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                          {showClient && r.clientName && (
                            <span className="inline-flex items-center gap-1.5">
                              <Buildings size={13} aria-hidden />
                              {r.clientId ? (
                                <Link href={`/clients/${r.clientId}`} className="hover:underline">
                                  {r.clientName}
                                </Link>
                              ) : (
                                r.clientName
                              )}
                            </span>
                          )}
                          {r.contactName && (
                            <span className="inline-flex items-center gap-1.5">
                              <User size={13} aria-hidden />
                              {r.contactName}
                              {r.contactEmail && ` · ${r.contactEmail}`}
                            </span>
                          )}
                          {r.location && (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin size={13} aria-hidden />
                              {r.location}
                            </span>
                          )}
                          {r.ownerName && (
                            <span className="inline-flex items-center gap-1.5">
                              <Clock size={13} aria-hidden />
                              {r.ownerName}
                            </span>
                          )}
                          {r.cycleId && r.cycleReference && (
                            <Link href={`/cycles/${r.cycleId}`} className="num hover:underline">
                              {r.cycleReference}
                            </Link>
                          )}
                        </div>

                        {r.notes && <p className="mt-2 max-w-prose text-xs leading-relaxed">{r.notes}</p>}
                        {r.cancelReason && (
                          <p className="mt-2 text-xs text-error">Cancelled — {r.cancelReason}</p>
                        )}

                        <div className="mt-3 flex flex-wrap gap-2">
                          {r.status === "REQUESTED" && (
                            <button
                              className="btn btn-sm"
                              type="button"
                              onClick={() => move(r.id, "CONFIRMED")}
                            >
                              <Check size={13} aria-hidden />
                              Confirm
                            </button>
                          )}
                          {!done && (
                            <>
                              <AppointmentSheet appointment={r} zone={zone} trigger="btn btn-quiet btn-sm" />
                              <button
                                className="btn btn-quiet btn-sm"
                                type="button"
                                onClick={() => move(r.id, "COMPLETED")}
                              >
                                <Check size={13} aria-hidden />
                                Held
                              </button>
                              <button
                                className="btn btn-quiet btn-sm"
                                type="button"
                                onClick={async () => {
                                  if (await confirm("Mark this appointment as a no-show?", { confirmLabel: "Mark no-show" }))
                                    move(r.id, "NO_SHOW");
                                }}
                              >
                                <Prohibit size={13} aria-hidden />
                                No show
                              </button>
                              <button
                                className="btn btn-danger btn-sm"
                                type="button"
                                onClick={() => {
                                  const reason = window.prompt("Why is it being cancelled?");
                                  if (reason !== null) move(r.id, "CANCELLED", reason);
                                }}
                              >
                                <Prohibit size={13} aria-hidden />
                                Cancel
                              </button>
                            </>
                          )}
                          {r.status === "CANCELLED" && (
                            <span className="stamp inline-flex items-center gap-1.5">
                              <CalendarX size={13} aria-hidden />
                              Kept on the record
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
