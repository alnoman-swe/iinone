"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ArrowRight, Lock } from "@/components/icons";
import { moveCycle } from "@/app/actions";
import { useToast } from "@/components/Toast";
import { FAILED } from "@/components/ActionForm";
import { Spinner } from "@/components/ui";
import type { State } from "@iinone/core/domain";

export type OfferView = {
  to: State;
  action: string;
  blockedBy: string | null;
  /** Tab suffix on this cycle where the block is cleared; absent for a missing role. */
  where?: string;
  destructive?: boolean;
};

/*
  The workflow rail. Actions you can take are buttons; actions that exist but
  are gated show as locked chips with the reason beside them — a gate is
  information, not an error, so it reads in slate rather than red. Where the
  gate can be cleared on this record, the reason links straight to that tab.
*/
export function TransitionBar({ cycleId, offers }: { cycleId: string; offers: OfferView[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState<State | null>(null);
  const { confirm, notify } = useToast();
  const open = offers.filter((o) => !o.blockedBy);
  const blocked = offers.filter((o) => o.blockedBy);

  if (offers.length === 0) {
    return <p className="help">This cycle is closed. No further transitions are available.</p>;
  }

  const confirmIfDestructive = (o: OfferView) =>
    o.destructive
      ? confirm(`${o.action}? This cannot be undone from here.`, { tone: "danger", confirmLabel: o.action })
      : Promise.resolve(true);

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
      {open.map((o) => (
        <button
          key={o.to}
          className={`btn btn-sm ${o.destructive ? "btn-danger" : ""}`}
          disabled={pending}
          onClick={async () => {
            if (!(await confirmIfDestructive(o))) return;
            setMoving(o.to);
            start(async () => {
              try {
                const result = await moveCycle(cycleId, o.to);
                setError(result?.error ?? null);
                if (!result?.error) notify(`${o.action} — done`);
              } catch (e) {
                console.error(e);
                setError(FAILED);
              } finally {
                setMoving(null);
              }
            });
          }}
          aria-busy={moving === o.to}
        >
          {moving === o.to && <Spinner />}
          {o.action}
        </button>
      ))}

      {blocked.map((o) => (
        <span key={o.to} className="inline-flex items-center gap-2 text-xs leading-tight">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1.5 font-semibold text-faint">
            <Lock size={11} aria-hidden />
            {o.action}
          </span>
          {o.where !== undefined ? (
            <Link
              href={`/cycles/${cycleId}${o.where}`}
              className="group inline-flex max-w-64 items-center gap-1 text-muted hover:text-primary"
            >
              <span>{o.blockedBy}</span>
              <ArrowRight size={12} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
            </Link>
          ) : (
            <span className="max-w-52 text-muted">{o.blockedBy}</span>
          )}
        </span>
      ))}

      {error && <p role="alert" className="w-full text-xs text-pen-red">{error}</p>}
    </div>
  );
}
