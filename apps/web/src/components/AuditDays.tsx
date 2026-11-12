"use client";

import { useActionState, useEffect } from "react";
import { CalendarPlus, MapPin, Trash } from "@/components/icons";
import { addAuditDay, removeAuditDay } from "@/app/actions";
import type { ActionResult } from "@/lib/action-result";
import { fmtDay, Hint, Spinner, Tag } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";

export type LoggedDay = { id: string; date: string; days: number; site: string; note: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The days a visit is actually spent auditing. They need not be consecutive:
 * five mandays can fall across ten calendar days and several sites, with
 * travel between them simply not logged. The sum is checked against the
 * mandays the approved programme allows — surfaced, not enforced, because an
 * extension on the day is a legitimate thing an audit team does.
 */
export function AuditDays({
  eventId,
  planned,
  days,
  sites,
  locked,
}: {
  eventId: string;
  planned: number;
  days: LoggedDay[];
  sites: { id: string; name: string }[];
  locked: boolean;
}) {
  const [state, action, pending] = useActionState(addAuditDay.bind(null, eventId), null as ActionResult | null);
  const { notify } = useToast();
  useEffect(() => {
    if (state?.saved) notify("Audit day logged");
  }, [state?.saved, notify]);

  const total = days.reduce((n, d) => n + d.days, 0);
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  const calendar = first && last ? Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1 : 0;
  const pen = total === 0 ? "muted" : total === planned ? "green" : total > planned ? "amber" : "blue";

  return (
    <div className="border-b border-outline-variant">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2">
        <span className="eyebrow">
          Audit days
          <Hint text="Days actually spent auditing. They need not be consecutive; travel is not logged. Checked against the mandays in the approved programme." />
        </span>
        <Tag pen={pen}>
          {total} of {planned || "—"} mandays scheduled
        </Tag>
        {calendar > 0 && (
          <span className="stamp">
            {fmtDay(first, false)} – {fmtDay(last, false)} · {plural(days.length, "date")} across{" "}
            {plural(calendar, "calendar day")}
          </span>
        )}
        {total > planned && planned > 0 && (
          <span className="text-xs text-pen-amber">More than the approved programme allows. Record why.</span>
        )}
      </div>

      {days.length > 0 && (
        <ul className="divide-y divide-outline-variant border-t border-outline-variant">
          {days.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
              <span className="num w-36 shrink-0">{fmtDay(d.date)}</span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted">
                <MapPin size={13} aria-hidden />
                <span className="truncate">
                  {d.site || "Remote / not on file"}
                  {d.note && <span className="text-faint"> · {d.note}</span>}
                </span>
              </span>
              <span className="num shrink-0">{plural(d.days, "manday")}</span>
              {!locked && (
                <ActionForm action={removeAuditDay.bind(null, d.id)} success="Audit day removed">
                  <Submit className="btn-text btn-sm">
                    <Trash size={14} aria-hidden />
                    <span className="sr-only">Remove {fmtDay(d.date)}</span>
                  </Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}

      {!locked && (
        <form
          action={action}
          key={state?.saved}
          className="grid gap-2 border-t border-outline-variant bg-ground px-4 py-3 sm:grid-cols-[150px_minmax(0,1fr)_90px_minmax(0,1fr)_auto]"
        >
          <input name="date" type="date" className="input" aria-label="Date" required />
          <select name="siteId" className="input" aria-label="Location" defaultValue={sites[0]?.id ?? ""}>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="">Remote / not on file</option>
          </select>
          <input
            name="days"
            type="number"
            min={0.25}
            max={10}
            step={0.25}
            defaultValue={1}
            className="input"
            aria-label="Mandays"
          />
          <input name="note" className="input" placeholder="Note (optional)" aria-label="Note" maxLength={200} />
          <button className="btn btn-quiet" type="submit" disabled={pending} aria-busy={pending}>
            {pending ? <Spinner /> : <CalendarPlus size={14} aria-hidden />} {pending ? "Adding…" : "Add day"}
          </button>
          {state?.error && (
            <p role="alert" className="text-xs font-medium text-pen-red sm:col-span-5">
              {state.error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
