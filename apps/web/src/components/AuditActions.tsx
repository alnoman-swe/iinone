"use client";

import { useState, useTransition } from "react";
import { planAudit } from "@/app/actions";
import { AUDIT_TYPES } from "@iinone/core/domain";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

export function AuditActions({ cycleId, existing }: { cycleId: string; existing: string[] }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useAction();
  const { notify } = useToast();
  const next = Object.keys(AUDIT_TYPES).filter(
    (t) => t === "SURVEILLANCE" || t === "SPECIAL" || !existing.includes(t),
  );
  const label = (t: string) => AUDIT_TYPES[t as keyof typeof AUDIT_TYPES];

  return (
    <div className="flex flex-wrap gap-2">
      {next.map((type) => (
        <button
          key={type}
          className="btn btn-quiet"
          disabled={pending}
          aria-busy={busy === type}
          onClick={() => {
            setBusy(type);
            start(async () => {
              if (await run(() => planAudit(cycleId, type))) notify(`${label(type)} planned`);
              setBusy(null);
            });
          }}
        >
          {busy === type && <Spinner />}
          Plan {label(type)}
        </button>
      ))}
    </div>
  );
}
