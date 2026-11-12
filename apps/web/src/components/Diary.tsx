"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Buildings,
  CalendarX,
  CaretLeft,
  CaretRight,
  Check,
  Clock,
  LinkSimple,
  MapPin,
  Prohibit,
  User,
  X,
} from "@/components/icons";

import { setAppointmentStatus } from "@/app/booking-actions";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES } from "@iinone/core/domain";
import { addDays, addMonthsKey, fmtKey, layoutDay, minutesOf, monthGrid, weekDays } from "@iinone/core/calendar";
import { timeValueIn } from "@iinone/core/timezone";
import { AppointmentSheet, type ApptDraft } from "@/components/AppointmentSheet";
import { useToast } from "@/components/Toast";
import { Callout, Empty, type Pen, STATUS_PEN, Tag } from "@/components/ui";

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
type View = "DAY" | "WEEK" | "MONTH" | "LIST";

const SCOPES: [Scope, string][] = [
  ["UPCOMING", "Upcoming"],
  ["TODAY", "Today"],
  ["PAST", "Past"],
  ["ALL", "Everything"],
];

const VIEWS: [View, string][] = [
  ["DAY", "Day"],
  ["WEEK", "Week"],
  ["MONTH", "Month"],
  ["LIST", "List"],
];

const DONE = ["CANCELLED", "COMPLETED", "NO_SHOW"];

/* Static strings so Tailwind sees every class. The left rule carries the status. */
const CHIP: Record<Pen, string> = {
  red: "bg-wash-red border-pen-red",
  blue: "bg-wash-blue border-pen-blue",
  green: "bg-wash-green border-pen-green",
  amber: "bg-wash-amber border-pen-amber",
  ink: "bg-surface-container-low border-outline",
  muted: "bg-surface-container-low border-outline",
};
const DOT: Record<Pen, string> = {
  red: "bg-pen-red",
  blue: "bg-pen-blue",
  green: "bg-pen-green",
  amber: "bg-pen-amber",
  ink: "bg-outline",
  muted: "bg-outline",
};

const pen = (r: DiaryRow): Pen => STATUS_PEN[r.status] ?? "muted";
const titleOf = (r: DiaryRow) => r.title || APPOINTMENT_KINDS[r.kind as keyof typeof APPOINTMENT_KINDS];
const statusOf = (r: DiaryRow) =>
  APPOINTMENT_STATUSES[r.status as keyof typeof APPOINTMENT_STATUSES] ?? r.status;
const hhmm = (mins: number) =>
  `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
const endLabel = (r: DiaryRow) => hhmm(minutesOf(r.timeValue) + r.durationMins);

/** Pixel height of one hour in the day and week grids. */
const HOUR = 56;

/**
 * The diary.
 *
 * Filtering happens in the browser rather than through the server: the whole
 * relevant page of appointments is already loaded, and a registrar flicking
 * between "today" and "upcoming" should not wait on a round trip to do it.
 *
 * Day, week and month are drawn from the server's day keys and wall-clock
 * times, never from a Date in the browser, so the grid is in the office's
 * zone whatever the viewer's machine is set to.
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
  const [view, setView] = useState<View>("WEEK");
  const [cursor, setCursor] = useState(todayKey);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("UPCOMING");
  const [owner, setOwner] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { confirm } = useToast();

  // Owner and search apply to every view; the scope tabs only to the list.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (owner && r.ownerId !== owner) return false;
        if (!q) return true;
        return [r.title, r.clientName, r.contactName, r.contactEmail, r.location]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  }, [rows, owner, query]);

  const byDay = useMemo(() => {
    const map = new Map<string, DiaryRow[]>();
    for (const r of filtered) map.set(r.dayKey, [...(map.get(r.dayKey) ?? []), r]);
    return map;
  }, [filtered]);

  const listDays = useMemo(() => {
    const list = filtered.filter((r) => {
      const at = new Date(r.start).getTime();
      return (
        scope === "ALL" ||
        (scope === "TODAY" && r.dayKey === todayKey) ||
        (scope === "UPCOMING" && at >= now.getTime()) ||
        (scope === "PAST" && at < now.getTime())
      );
    });
    if (scope === "PAST") list.reverse();

    // Grouped by day, because that is how a diary is read.
    const days: { key: string; label: string; items: DiaryRow[] }[] = [];
    for (const r of list) {
      const last = days.at(-1);
      if (last?.key === r.dayKey) last.items.push(r);
      else days.push({ key: r.dayKey, label: r.dayLabel, items: [r] });
    }
    return days;
  }, [filtered, scope, now, todayKey]);

  // The days the current calendar view covers, and the label over it.
  const { days, title, step } = useMemo(() => {
    if (view === "DAY")
      return {
        days: [cursor],
        title: fmtKey(cursor, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        step: (n: number) => addDays(cursor, n),
      };
    if (view === "MONTH")
      return {
        days: monthGrid(cursor).flat().filter((k) => k.startsWith(cursor.slice(0, 7))),
        title: fmtKey(cursor, { month: "long", year: "numeric" }),
        step: (n: number) => addMonthsKey(cursor, n),
      };
    const week = weekDays(cursor);
    const sameMonth = week[0].slice(0, 7) === week[6].slice(0, 7);
    return {
      days: week,
      title: `${fmtKey(week[0], sameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${fmtKey(week[6], { day: "numeric", month: "short", year: "numeric" })}`,
      step: (n: number) => addDays(cursor, n * 7),
    };
  }, [view, cursor]);

  const inRange = days.reduce((n, k) => n + (byDay.get(k)?.length ?? 0), 0);
  const next = filtered.find((r) => r.dayKey > days[days.length - 1]);
  const selected = filtered.find((r) => r.id === selectedId) ?? null;
  const nowMin = minutesOf(timeValueIn(zone, now));

  const openDay = (key: string) => {
    setCursor(key);
    setView("DAY");
  };

  const move = (id: string, status: string, reason = "") =>
    start(async () => {
      const res = await setAppointmentStatus(id, status, reason);
      setError(res && "error" in res ? (res.error ?? null) : null);
    });

  const entry = (r: DiaryRow) => (
    <EntryBody r={r} zone={zone} showClient={showClient} move={move} confirm={confirm} />
  );

  return (
    <div className="space-y-4">
      {/* Navigation and view. The title is the period, read the way a paper diary heads its page. */}
      <div className="flex flex-wrap items-center gap-3">
        {view !== "LIST" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => setCursor(todayKey)}
              disabled={days.includes(todayKey) && view !== "MONTH"}
            >
              Today
            </button>
            <button type="button" className="btn btn-quiet btn-sm px-2" aria-label="Previous" onClick={() => setCursor(step(-1))}>
              <CaretLeft size={16} aria-hidden />
            </button>
            <button type="button" className="btn btn-quiet btn-sm px-2" aria-label="Next" onClick={() => setCursor(step(1))}>
              <CaretRight size={16} aria-hidden />
            </button>
          </div>
        )}
        <h2 className="panel-title flex-1 text-lg" aria-live="polite">
          {view === "LIST" ? "All appointments" : title}
          {view !== "LIST" && (
            <span className="stamp ml-3 align-middle font-normal">
              {inRange} appointment{inRange === 1 ? "" : "s"}
            </span>
          )}
        </h2>

        <div
          role="group"
          aria-label="Diary view"
          className="inline-flex rounded-lg border border-outline-variant bg-surface-container-low p-0.5"
        >
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:text-on-surface aria-pressed:bg-surface-container aria-pressed:text-on-surface aria-pressed:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {view === "LIST" ? (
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
        ) : (
          <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {(["REQUESTED", "CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"] as const).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${DOT[STATUS_PEN[s] ?? "muted"]}`} aria-hidden />
                {APPOINTMENT_STATUSES[s]}
              </span>
            ))}
          </div>
        )}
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

      {view === "LIST" ? (
        listDays.length === 0 ? (
          <section className="panel">
            <Empty>
              Nothing in the diary for this filter. Book one by hand, or share a booking link and let
              clients pick their own time.
            </Empty>
          </section>
        ) : (
          <div className={`space-y-4 ${pending ? "opacity-60" : ""}`}>
            {listDays.map(({ key, label, items }) => (
              <section key={key} className="panel">
                <div className="panel-head">
                  <h2 className="panel-title">{label}</h2>
                  <span className="stamp">
                    {items.length} appointment{items.length === 1 ? "" : "s"}
                  </span>
                </div>
                <ul>
                  {items.map((r) => (
                    <li
                      key={r.id}
                      className="grid grid-cols-[5.5rem_1fr] gap-4 border-t border-outline-variant px-6 py-4"
                    >
                      {/* The time rail. Reading down it is the whole point of a diary. */}
                      <div className="pt-0.5">
                        <div className={`num text-lg font-semibold ${DONE.includes(r.status) ? "text-faint line-through" : ""}`}>
                          {r.timeLabel}
                        </div>
                        <div className="stamp">{r.durationMins} min</div>
                      </div>
                      {entry(r)}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )
      ) : (
        <div className={`grid items-start gap-4 ${selected ? "lg:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}>
          <div className={`space-y-2 ${pending ? "opacity-60" : ""}`}>
            {inRange === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-outline-variant px-4 py-2.5 text-sm text-muted">
                <span>Nothing booked in this period.</span>
                {next && (
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCursor(next.dayKey)}>
                    Next: {next.dayLabel}, {next.timeLabel}
                    <CaretRight size={14} aria-hidden />
                  </button>
                )}
              </div>
            )}
            {view === "MONTH" ? (
              <MonthGrid
                cursor={cursor}
                byDay={byDay}
                todayKey={todayKey}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onOpenDay={openDay}
              />
            ) : (
              <TimeGrid
                days={days}
                byDay={byDay}
                todayKey={todayKey}
                nowMin={nowMin}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onOpenDay={view === "WEEK" ? openDay : undefined}
              />
            )}
          </div>

          {selected && (
            <aside className="panel lg:sticky lg:top-4" aria-label="Appointment details">
              <div className="panel-head items-start">
                <div>
                  <p className="eyebrow">{selected.dayLabel}</p>
                  <p className="num mt-1 text-lg font-semibold">
                    {selected.timeLabel} – {endLabel(selected)}
                    <span className="stamp ml-2 font-normal">{selected.durationMins} min</span>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm px-2"
                  aria-label="Close details"
                  onClick={() => setSelectedId(null)}
                >
                  <X size={14} aria-hidden />
                </button>
              </div>
              <div className="border-t border-outline-variant px-6 py-4">{entry(selected)}</div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

type GridProps = {
  byDay: Map<string, DiaryRow[]>;
  todayKey: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

/** Day and week: hours down the side, one column per day, meetings drawn to their length. */
function TimeGrid({
  days,
  byDay,
  todayKey,
  nowMin,
  selectedId,
  onSelect,
  onOpenDay,
}: GridProps & { days: string[]; nowMin: number; onOpenDay?: (key: string) => void }) {
  const events = days.flatMap((k) => byDay.get(k) ?? []);
  // Office hours by default, stretched to whatever is actually booked.
  const from = Math.min(8, ...events.map((r) => Math.floor(minutesOf(r.timeValue) / 60)));
  const to = Math.max(18, ...events.map((r) => Math.ceil((minutesOf(r.timeValue) + r.durationMins) / 60)));
  const until = Math.min(24, to);
  const hours = Array.from({ length: until - from }, (_, i) => from + i);
  const height = hours.length * HOUR;
  const cols = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` };
  const wide = days.length > 1;

  return (
    <section className="panel overflow-x-auto">
      <div className={wide ? "min-w-[44rem]" : ""}>
        <div className="grid border-b border-outline-variant" style={cols}>
          <div />
          {days.map((k) => {
            const isToday = k === todayKey;
            const head = (
              <>
                <span className="eyebrow">{fmtKey(k, { weekday: wide ? "short" : "long" })}</span>
                <span
                  className={`num grid size-8 place-items-center rounded-full text-base font-semibold ${
                    isToday ? "bg-primary text-on-primary" : "text-on-surface"
                  }`}
                >
                  {fmtKey(k, { day: "numeric" })}
                </span>
              </>
            );
            return onOpenDay ? (
              <button
                key={k}
                type="button"
                onClick={() => onOpenDay(k)}
                aria-label={`Open ${fmtKey(k, { weekday: "long", day: "numeric", month: "long" })}`}
                className="flex flex-col items-center gap-1 border-l border-outline-variant py-2.5 transition-colors hover:bg-surface-container-low"
              >
                {head}
              </button>
            ) : (
              <div key={k} className="flex flex-col items-center gap-1 border-l border-outline-variant py-2.5">
                {head}
              </div>
            );
          })}
        </div>

        <div className="max-h-[42rem] overflow-y-auto">
          <div className="grid" style={cols}>
            <div className="relative" style={{ height }}>
              {hours.map((h, i) => (
                <span
                  key={h}
                  className="num absolute right-2 -translate-y-1/2 text-[0.6875rem] text-muted"
                  style={{ top: i * HOUR }}
                >
                  {i === 0 ? "" : hhmm(h * 60)}
                </span>
              ))}
            </div>

            {days.map((k) => {
              const laid = layoutDay(
                (byDay.get(k) ?? []).map((r) => {
                  const s = minutesOf(r.timeValue);
                  // ponytail: a meeting past midnight is clipped to its first day.
                  return { r, start: s, end: Math.min(until * 60, s + Math.max(r.durationMins, 15)) };
                }),
              );
              const showNow = k === todayKey && nowMin >= from * 60 && nowMin <= until * 60;
              return (
                <div
                  key={k}
                  className={`relative border-l border-outline-variant ${k === todayKey ? "bg-primary-wash/40" : ""}`}
                  style={{
                    height,
                    backgroundImage:
                      "linear-gradient(to bottom, var(--color-outline-variant) 1px, transparent 1px)",
                    backgroundSize: `100% ${HOUR}px`,
                  }}
                >
                  {laid.map(({ r, start, end, col, cols: n }) => {
                    const done = DONE.includes(r.status);
                    const h = ((end - start) / 60) * HOUR;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => onSelect(r.id)}
                        aria-label={`${r.timeLabel} ${titleOf(r)}, ${statusOf(r)}`}
                        aria-pressed={selectedId === r.id}
                        className={`absolute overflow-hidden rounded-md border-l-[3px] px-2 py-1 text-left text-xs shadow-sm transition-[box-shadow,transform] hover:z-10 hover:shadow-md focus-visible:z-10 aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-primary ${CHIP[pen(r)]} ${done ? "opacity-60" : ""}`}
                        style={{
                          top: ((start - from * 60) / 60) * HOUR + 1,
                          height: Math.max(h - 2, 20),
                          left: `calc(${(col / n) * 100}% + 2px)`,
                          width: `calc(${100 / n}% - 4px)`,
                        }}
                      >
                        <span className={`block truncate font-semibold text-on-surface ${r.status === "CANCELLED" ? "line-through" : ""}`}>
                          {titleOf(r)}
                        </span>
                        {h >= 36 && (
                          <span className="num block truncate text-muted">
                            {r.timeLabel} – {endLabel(r)}
                            {r.clientName ? ` · ${r.clientName}` : ""}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {showNow && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-pen-red"
                      style={{ top: ((nowMin - from * 60) / 60) * HOUR }}
                      aria-hidden
                    >
                      <span className="absolute -left-1 -top-1 size-2.5 rounded-full bg-pen-red" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Month: whole weeks, three meetings a day before "more" opens the day. */
function MonthGrid({
  cursor,
  byDay,
  todayKey,
  selectedId,
  onSelect,
  onOpenDay,
}: GridProps & { cursor: string; onOpenDay: (key: string) => void }) {
  const weeks = monthGrid(cursor);
  const month = cursor.slice(0, 7);
  const SHOW = 3;

  return (
    <section className="panel">
      <div className="grid grid-cols-7 border-b border-outline-variant">
        {weeks[0].map((k) => (
          <div key={k} className="eyebrow px-2 py-2.5 text-center">
            {fmtKey(k, { weekday: "short" })}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {weeks.flat().map((k, i) => {
          const items = byDay.get(k) ?? [];
          const outside = !k.startsWith(month);
          const isToday = k === todayKey;
          return (
            <div
              key={k}
              className={`group min-h-[5.5rem] border-outline-variant p-1.5 sm:min-h-[7.5rem] ${i % 7 ? "border-l" : ""} ${
                i >= 7 ? "border-t" : ""
              } ${outside ? "bg-surface-container-low/60" : ""}`}
            >
              <button
                type="button"
                onClick={() => onOpenDay(k)}
                aria-label={`Open ${fmtKey(k, { weekday: "long", day: "numeric", month: "long" })}, ${items.length} appointments`}
                className={`num mb-1 grid size-7 place-items-center rounded-full text-xs font-semibold transition-colors ${
                  isToday
                    ? "bg-primary text-on-primary"
                    : outside
                      ? "text-faint hover:bg-surface-variant"
                      : "text-on-surface hover:bg-surface-variant"
                }`}
              >
                {fmtKey(k, { day: "numeric" })}
              </button>

              {/* Phones get dots; there is no room for a title in a seventh of the screen. */}
              <div className="flex flex-wrap gap-1 px-1 sm:hidden">
                {items.map((r) => (
                  <span key={r.id} className={`size-1.5 rounded-full ${DOT[pen(r)]}`} aria-hidden />
                ))}
              </div>

              <ul className="hidden space-y-0.5 sm:block">
                {items.slice(0, SHOW).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(r.id)}
                      aria-pressed={selectedId === r.id}
                      className={`flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-xs transition-colors hover:bg-surface-variant aria-pressed:bg-surface-variant ${
                        DONE.includes(r.status) ? "opacity-60" : ""
                      }`}
                    >
                      <span className={`size-1.5 shrink-0 rounded-full ${DOT[pen(r)]}`} aria-hidden />
                      <span className="num shrink-0 text-muted">{r.timeLabel}</span>
                      <span className={`truncate font-medium ${r.status === "CANCELLED" ? "line-through" : ""}`}>
                        {titleOf(r)}
                      </span>
                    </button>
                  </li>
                ))}
                {items.length > SHOW && (
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenDay(k)}
                      className="px-1.5 text-xs font-medium text-primary hover:underline"
                    >
                      +{items.length - SHOW} more
                    </button>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** One appointment's particulars and actions — the list row and the calendar's detail panel share it. */
function EntryBody({
  r,
  zone,
  showClient,
  move,
  confirm,
}: {
  r: DiaryRow;
  zone: string;
  showClient: boolean;
  move: (id: string, status: string, reason?: string) => void;
  confirm: ReturnType<typeof useToast>["confirm"];
}) {
  const done = DONE.includes(r.status);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{titleOf(r)}</span>
        <Tag pen={pen(r)}>{statusOf(r)}</Tag>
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
      {r.cancelReason && <p className="mt-2 text-xs text-error">Cancelled — {r.cancelReason}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {r.status === "REQUESTED" && (
          <button className="btn btn-sm" type="button" onClick={() => move(r.id, "CONFIRMED")}>
            <Check size={13} aria-hidden />
            Confirm
          </button>
        )}
        {!done && (
          <>
            <AppointmentSheet appointment={r} zone={zone} trigger="btn btn-quiet btn-sm" />
            <button className="btn btn-quiet btn-sm" type="button" onClick={() => move(r.id, "COMPLETED")}>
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
  );
}
