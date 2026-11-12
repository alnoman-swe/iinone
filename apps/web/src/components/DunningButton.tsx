"use client";

import { useTransition } from "react";
import { BellRinging } from "@/components/icons";
import { runDunning } from "@/app/invoice-actions";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

/**
 * Runs the reminder sweep by hand. The same function is what a cron would call;
 * the Reminder table's unique constraint means pressing this twice in a row
 * sends nothing the second time.
 */
export function DunningButton() {
  const [pending, start] = useTransition();
  const run = useAction();
  const { notify } = useToast();

  return (
    <button
      className="btn btn-quiet"
      disabled={pending}
      aria-busy={pending}
      onClick={() =>
        start(async () => {
          let sent = 0;
          if (!(await run(async () => {
            const r = await runDunning();
            if (!("error" in r)) sent = r.sent ?? 0;
            return r;
          })))
            return;
          notify(sent === 0 ? "Nothing due to chase." : `${sent} reminder${sent === 1 ? "" : "s"} sent.`, sent ? "success" : "info");
        })
      }
    >
      {pending ? <Spinner /> : <BellRinging size={14} aria-hidden />} {pending ? "Running…" : "Run reminders"}
    </button>
  );
}
