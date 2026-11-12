"use client";

import { useRef, type ReactNode } from "react";
import { useToast } from "@/components/Toast";
import { useBusy } from "@/components/ActionForm";
import { Spinner } from "@/components/ui";

/**
 * A submit button for a server-action form that asks before it fires. Server
 * components cannot attach onSubmit, so the confirmation lives on the button:
 * a declined confirm cancels the click and the form never posts. The confirm
 * is now a toast rather than a blocking `window.confirm`, so the click always
 * has to be prevented first and the submit re-fired once the toast resolves —
 * the `bypass` ref lets that re-fired click through without asking again.
 */
export function ConfirmSubmit({
  message,
  /** Variant classes; the base `btn` is always applied. */
  className = "btn-danger",
  children,
}: {
  message: string;
  className?: string;
  children: ReactNode;
}) {
  const { confirm } = useToast();
  const bypass = useRef(false);
  const busy = useBusy();

  return (
    <button
      type="submit"
      className={`btn ${className}`}
      disabled={busy}
      aria-busy={busy}
      onClick={(e) => {
        if (bypass.current) {
          bypass.current = false;
          return;
        }
        e.preventDefault();
        const button = e.currentTarget;
        void confirm(message, { tone: "danger" }).then((ok) => {
          if (!ok) return;
          bypass.current = true;
          button.form?.requestSubmit(button);
        });
      }}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}
