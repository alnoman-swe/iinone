"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilePlus, Sparkle } from "@/components/icons";
import { createInvoice, generateInvoices } from "@/app/invoice-actions";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Hint, Spinner } from "@/components/ui";

/** The two ways an invoice comes into being, side by side on the cycle tab. */
export function InvoiceCreate({ cycleId, canGenerate }: { cycleId: string; canGenerate: boolean }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"generate" | "new" | null>(null);
  const router = useRouter();
  const run = useAction();
  const { notify } = useToast();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canGenerate && (
        <span className="inline-flex items-center">
          <button
            className="btn btn-quiet"
            disabled={pending}
            aria-busy={busy === "generate"}
            onClick={() => {
              setBusy("generate");
              start(async () => {
                if (await run(() => generateInvoices(cycleId))) notify("Draft invoices generated");
                setBusy(null);
              });
            }}
          >
            {busy === "generate" ? <Spinner /> : <Sparkle size={14} aria-hidden />} Generate from fee schedule
          </button>
          <Hint text="Creates draft invoices from the approved programme's fee schedule. Drafts can be edited before they are issued." />
        </span>
      )}

      <button
        className="btn"
        disabled={pending}
        aria-busy={busy === "new"}
        onClick={() => {
          setBusy("new");
          start(async () => {
            let id: string | undefined;
            const ok = await run(async () => {
              const r = await createInvoice(cycleId);
              if ("id" in r) id = r.id;
              return r;
            });
            setBusy(null);
            if (ok && id) router.push(`/cycles/${cycleId}/invoices/${id}`);
          });
        }}
      >
        {busy === "new" ? <Spinner /> : <FilePlus size={14} aria-hidden />} New invoice
      </button>
    </div>
  );
}
