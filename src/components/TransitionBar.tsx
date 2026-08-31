"use client";

import { useState, useTransition } from "react";
import { Lock } from "lucide-react";
import { moveCycle } from "@/app/actions";
import type { State } from "@/lib/domain";

export type OfferView = {
  to: State;
  action: string;
  blockedBy: string | null;
  destructive?: boolean;
};

/*
  The workflow rail. Actions you can take are buttons; actions that exist but
  are gated show as locked chips with the reason beside them — a gate is
  information, not an error, so it reads in slate rather than red.
*/
export function TransitionBar({ cycleId, offers }: { cycleId: string; offers: OfferView[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const open = offers.filter((o) => !o.blockedBy);
  const blocked = offers.filter((o) => o.blockedBy);

  if (offers.length === 0) {
    return <p className="help">This cycle is closed. No further transitions are available.</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
      {open.map((o) => (
        <button
          key={o.to}
          className={`btn btn-sm ${o.destructive ? "btn-danger" : ""}`}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await moveCycle(cycleId, o.to);
              setError(result?.error ?? null);
            })
          }
        >
          {o.action}
        </button>
      ))}

      {blocked.map((o) => (
        <span key={o.to} className="inline-flex items-center gap-2 text-xs leading-tight">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1.5 font-semibold text-faint">
            <Lock size={11} strokeWidth={2.2} aria-hidden />
            {o.action}
          </span>
          <span className="max-w-52 text-muted">{o.blockedBy}</span>
        </span>
      ))}

      {error && <p className="w-full text-xs text-pen-red">{error}</p>}
    </div>
  );
}
