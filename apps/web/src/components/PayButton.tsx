"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { settleByToken } from "@/app/invoice-actions";
import { FAILED } from "@/components/ActionForm";
import { Spinner } from "@/components/ui";

/**
 * The payer's one control. With the manual adapter this settles directly and
 * says so plainly — pretending a demo button is a card form would be a lie told
 * to a real client.
 */
export function PayButton({ slug, token, label, demo }: { slug: string; token: string; label: string; demo: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <button
        className="btn btn-lg w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              const r = await settleByToken(slug, token);
              setError("error" in r ? (r.error ?? null) : null);
            } catch (e) {
              unstable_rethrow(e);
              console.error(e);
              setError(FAILED);
            }
          })
        }
      >
        {pending && <Spinner />}
        {pending ? "Processing…" : label}
      </button>

      {demo && (
        <p className="help text-center">
          No card processor is connected to this deployment. Confirming records the payment
          directly against the invoice.
        </p>
      )}
      {error && (
        <p role="alert" className="text-center text-xs text-pen-red">
          {error}
        </p>
      )}
    </div>
  );
}
