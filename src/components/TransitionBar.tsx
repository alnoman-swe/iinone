"use client";

import { useState, useTransition } from "react";
import { moveCycle } from "@/app/actions";
import type { State } from "@/lib/domain";

export type OfferView = {
  to: State;
  action: string;
  blockedBy: string | null;
  destructive?: boolean;
};

export function TransitionBar({ cycleId, offers }: { cycleId: string; offers: OfferView[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const blocked = offers.filter((o) => o.blockedBy);

  if (offers.length === 0) {
    return <p className="help">This cycle is closed. No further transitions are available.</p>;
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-2">
        {offers.map((o) => (
          <button
            key={o.to}
            className={`btn ${o.destructive ? "btn-danger" : o.blockedBy ? "btn-quiet" : ""}`}
            disabled={!!o.blockedBy || pending}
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
      </div>

      {blocked.length > 0 && (
        <ul className="space-y-1">
          {blocked.map((o) => (
            <li key={o.to} className="flex gap-2 text-xs leading-relaxed text-muted">
              <span className="stamp shrink-0 pt-px">{o.action}</span>
              <span className="text-pen-red">{o.blockedBy}</span>
            </li>
          ))}
        </ul>
      )}

      {error && <p className="text-xs text-pen-red">{error}</p>}
    </div>
  );
}
