"use client";

import { useState, useTransition } from "react";
import { resendEmail } from "@/app/invoice-actions";

export function ResendButton({ emailId }: { emailId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div>
      <button
        className="btn btn-quiet btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await resendEmail(emailId);
            setNote(
              r.error ??
                (r.status === "PENDING"
                  ? "Recorded in the outbox — no email transport is configured."
                  : "Sent"),
            );
          })
        }
      >
        {pending ? "Sending…" : "Retry"}
      </button>
      {note && <p className="stamp mt-0.5 max-w-64 whitespace-normal">{note}</p>}
    </div>
  );
}
