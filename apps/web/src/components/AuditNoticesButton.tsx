"use client";

import { useTransition } from "react";
import { BellRinging } from "@/components/icons";
import { runAuditNotices } from "@/app/actions";
import { useAction } from "@/components/ActionForm";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

/**
 * Sends the advance notices that have come due — six months, three, one and
 * one week before each audit. The same sweep a daily cron would call; the
 * AuditReminder table's unique constraint makes a second press send nothing.
 */
export function AuditNoticesButton() {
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
            const r = await runAuditNotices();
            if (!("error" in r)) sent = r.sent;
            return r;
          })))
            return;
          notify(sent === 0 ? "No notices due today." : `${sent} notice${sent === 1 ? "" : "s"} sent.`, sent ? "success" : "info");
        })
      }
    >
      {pending ? <Spinner /> : <BellRinging size={14} aria-hidden />} {pending ? "Sending…" : "Send audit notices"}
    </button>
  );
}
