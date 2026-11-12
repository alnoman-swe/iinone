"use client";

import { useTransition } from "react";
import { resendEmail } from "@/app/invoice-actions";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

export function ResendButton({ emailId }: { emailId: string }) {
  const [pending, start] = useTransition();
  const run = useAction();
  const { notify } = useToast();

  return (
    <button
      className="btn btn-quiet btn-sm"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        start(async () => {
          let status: string | undefined;
          if (!(await run(async () => {
            const r = await resendEmail(emailId);
            status = r.status;
            return r;
          })))
            return;
          if (status === "PENDING") notify("Recorded in the outbox — no email transport is configured.", "info");
          else notify("Email sent");
        })
      }
    >
      {pending && <Spinner />}
      {pending ? "Sending…" : "Retry"}
    </button>
  );
}
