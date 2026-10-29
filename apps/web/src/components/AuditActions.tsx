"use client";

import { useTransition } from "react";
import { planAudit } from "@/app/actions";
import { AUDIT_TYPES } from "@iinone/core/domain";

export function AuditActions({ cycleId, existing }: { cycleId: string; existing: string[] }) {
  const [pending, start] = useTransition();
  const next = Object.keys(AUDIT_TYPES).filter(
    (t) => t === "SURVEILLANCE" || t === "SPECIAL" || !existing.includes(t),
  );

  return (
    <div className="flex flex-wrap gap-2">
      {next.map((type) => (
        <button
          key={type}
          className="btn btn-quiet"
          disabled={pending}
          onClick={() => start(() => planAudit(cycleId, type))}
        >
          Plan {AUDIT_TYPES[type as keyof typeof AUDIT_TYPES]}
        </button>
      ))}
    </div>
  );
}
