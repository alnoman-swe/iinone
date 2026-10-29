"use client";

import { useState, useTransition } from "react";
import { BellRinging } from "@/components/icons";
import { runDunning } from "@/app/invoice-actions";

/**
 * Runs the reminder sweep by hand. The same function is what a cron would call;
 * the Reminder table's unique constraint means pressing this twice in a row
 * sends nothing the second time.
 */
export function DunningButton() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-2">
      <button
        className="btn btn-quiet"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runDunning();
            setNote(
              "error" in r
                ? (r.error ?? null)
                : r.sent === 0
                  ? "Nothing due to chase."
                  : `${r.sent} reminder${r.sent === 1 ? "" : "s"} sent.`,
            );
          })
        }
      >
        <BellRinging size={14} aria-hidden /> {pending ? "Running…" : "Run reminders"}
      </button>
      {note && <span className="stamp">{note}</span>}
    </div>
  );
}
