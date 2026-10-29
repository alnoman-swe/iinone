"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilePlus, Sparkle } from "@/components/icons";
import { createInvoice, generateInvoices } from "@/app/invoice-actions";

/** The two ways an invoice comes into being, side by side on the cycle tab. */
export function InvoiceCreate({ cycleId, canGenerate }: { cycleId: string; canGenerate: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canGenerate && (
        <button
          className="btn btn-quiet"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await generateInvoices(cycleId);
              setError("error" in r ? (r.error ?? null) : null);
            })
          }
        >
          <Sparkle size={14} aria-hidden /> Generate from fee schedule
        </button>
      )}

      <button
        className="btn"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await createInvoice(cycleId);
            if ("error" in r && r.error) return setError(r.error);
            if ("id" in r && r.id) router.push(`/cycles/${cycleId}/invoices/${r.id}`);
          })
        }
      >
        <FilePlus size={14} aria-hidden /> New invoice
      </button>

      {error && <span role="alert" className="text-xs text-pen-red">{error}</span>}
    </div>
  );
}
