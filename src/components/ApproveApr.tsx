"use client";

import { useState, useTransition } from "react";
import { approveApr } from "@/app/actions";

export function ApproveApr({ aprId }: { aprId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex items-center gap-2">
      <button
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await approveApr(aprId);
            setError(result?.error ?? null);
          })
        }
      >
        {pending ? "Approving…" : "Approve programme"}
      </button>
      {error && <span role="alert" className="text-xs text-pen-red">{error}</span>}
    </span>
  );
}
