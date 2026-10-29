"use client";

import { useState, useTransition } from "react";
import { BellRinging } from "@/components/icons";
import { runAuditNotices } from "@/app/actions";

/**
 * Sends the advance notices that have come due — six months, three, one and
 * one week before each audit. The same sweep a daily cron would call; the
 * AuditReminder table's unique constraint makes a second press send nothing.
 */
export function AuditNoticesButton() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-2">
      <button
        className="btn btn-quiet"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runAuditNotices();
            setNote(
              "error" in r
                ? r.error
                : r.sent === 0
                  ? "No notices due today."
                  : `${r.sent} notice${r.sent === 1 ? "" : "s"} sent.`,
            );
          })
        }
      >
        <BellRinging size={14} aria-hidden /> {pending ? "Sending…" : "Send audit notices"}
      </button>
      {note && <span className="stamp">{note}</span>}
    </div>
  );
}
