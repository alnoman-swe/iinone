import { CalendarCheck, CalendarDots, Certificate, ClockCountdown } from "@/components/icons";
import { daySpan, NOTICE_STEPS, type Upcoming } from "@iinone/core/audit-reminders";
import { fmtDay, Tag } from "@/components/ui";

const DAY = 86_400_000;
const rtf = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });

/** "in 5 months", "in 3 weeks", "tomorrow", "12 days ago" — the scale a client plans in. */
function fromNow(d: Date, now: Date) {
  const days = Math.round((d.getTime() - now.getTime()) / DAY);
  if (Math.abs(days) < 14) return rtf.format(days, "day");
  if (Math.abs(days) < 60) return rtf.format(Math.round(days / 7), "week");
  return rtf.format(Math.round(days / 30.44), "month");
}

const lead = NOTICE_STEPS.map((s) => s.lead).join(", ").replace(/, ([^,]*)$/, " and $1");

/**
 * The client's own horizon: every audit ahead and the certificate's expiry,
 * soonest first. Each line says when it must happen by, how far off that is,
 * and — once agreed — exactly which days, since audit days need not run back
 * to back.
 */
/** `now` is the office's calendar date, todayIn(bodyZone): every date here is a calendar date. */
export function WhatsComing({ items, now }: { items: Upcoming[]; now: Date }) {
  if (items.length === 0) return null;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">What&rsquo;s coming</h2>
        <span className="stamp">We write {lead} before each audit</span>
      </div>
      <ol className="px-6 pb-5">
        {items.map((item, i) => {
          const span = item.visit?.days ? daySpan(item.visit.days) : null;
          const booked = item.visit?.plannedStart ?? null;
          const anchor = booked ?? item.dueDate;
          const expiry = item.type === "EXPIRY";
          const Icon = expiry ? Certificate : booked ? CalendarCheck : CalendarDots;
          const pen = booked
            ? "green"
            : item.status === "OVERDUE"
              ? "red"
              : item.status === "DUE_SOON"
                ? "amber"
                : "muted";
          const tag = expiry
            ? "Certificate"
            : booked
              ? "Dates agreed"
              : item.status === "OVERDUE"
                ? "Overdue"
                : item.status === "DUE_SOON"
                  ? "Booking now"
                  : "To be scheduled";

          return (
            <li key={item.key} className="relative flex gap-4 pt-4">
              {/* The rail: a hairline joining each step to the next. */}
              {i < items.length - 1 && (
                <span aria-hidden className="absolute left-[17px] top-12 bottom-[-16px] w-px bg-outline-variant" />
              )}
              <span
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                  booked ? "border-pen-green/40 bg-wash-green text-pen-green" : "border-outline-variant bg-surface-container-low text-muted"
                }`}
              >
                <Icon size={16} aria-hidden />
              </span>

              <div className="min-w-0 flex-1 pb-1">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <h3 className="text-sm font-semibold">{item.label}</h3>
                  <Tag pen={pen}>{tag}</Tag>
                  {anchor && (
                    <span className="ml-auto flex items-center gap-1 text-xs text-muted">
                      <ClockCountdown size={13} aria-hidden />
                      {fromNow(anchor, now)}
                    </span>
                  )}
                </div>

                <p className="mt-1 text-sm text-muted">
                  {expiry ? (
                    <>Valid until {fmtDay(item.dueDate, false)}. Recertification renews it.</>
                  ) : span ? (
                    <>
                      {span.total} audit day{span.total === 1 ? "" : "s"} between {fmtDay(span.first, false)} and{" "}
                      {fmtDay(span.last, false)}
                      {item.dueDate && <> · must be complete by {fmtDay(item.dueDate, false)}</>}
                    </>
                  ) : booked ? (
                    <>Starts {fmtDay(booked, false)}</>
                  ) : item.dueDate ? (
                    <>Must be complete by {fmtDay(item.dueDate, false)}. We will agree dates with you.</>
                  ) : (
                    <>Dates to be agreed with you.</>
                  )}
                </p>

                {span && span.sorted.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Audit days">
                    {span.sorted.map((d) => (
                      <li
                        key={d.date.toISOString() + (d.site?.name ?? "")}
                        className="rounded-md border border-outline-variant px-2 py-0.5 text-xs"
                        title={d.site?.name ?? "Remote"}
                      >
                        <span className="num">{fmtDay(d.date)}</span>
                        <span className="text-muted"> · {d.site?.name ?? "Remote"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
