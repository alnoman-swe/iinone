"use client";

import { useSyncExternalStore } from "react";

import { detectZone, dateTimeIn, zoneOffsetLabel } from "@iinone/core/timezone";

/**
 * An appointment time, in the clock of whoever is reading it.
 *
 * The server renders it in a known zone — the certification body's, or the one
 * the booking was made in — and after hydration it switches to the machine's own
 * if that differs, with the zone named so nobody has to guess. `useSyncExternal
 * Store` keeps the first client render identical to the HTML, which is what
 * stops this being a hydration mismatch.
 *
 * Used wherever a time is shown to someone whose location we do not control: a
 * client in the portal, a booker on their confirmation page.
 */
const noop = () => () => {};

export function LocalTime({
  iso,
  zone,
  /** The server's rendering, so the first paint needs no JavaScript. */
  fallback,
}: {
  iso: string;
  zone: string;
  fallback: string;
}) {
  const here = useSyncExternalStore(noop, detectZone, () => zone);
  const at = new Date(iso);

  if (here === zone) return <>{`${fallback} (${zoneOffsetLabel(zone, at)})`}</>;

  return (
    <>
      {`${dateTimeIn(here, at)} (${zoneOffsetLabel(here, at)})`}
      <span className="stamp ml-2">
        {fallback} in {zone.replace(/_/g, " ")}
      </span>
    </>
  );
}
