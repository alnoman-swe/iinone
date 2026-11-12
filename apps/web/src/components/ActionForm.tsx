"use client";

import { createContext, useContext, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { unstable_rethrow } from "next/navigation";
import { useToast } from "@/components/Toast";
import { Spinner } from "@/components/ui";

/** Whatever a server action hands back; only an `error` string in it means a refusal. */
type Outcome = unknown;

const refusalOf = (r: Outcome) =>
  r && typeof r === "object" && "error" in r && typeof r.error === "string" && r.error ? r.error : null;

export const FAILED = "That didn't go through. Check your connection and try again.";

/** True while the enclosing ActionForm or SettingsForm is in flight. */
export const Busy = createContext(false);

/**
 * A server-action form for a server component page. The action's refusal comes
 * back as a toast instead of an error page, a success can say so, and the
 * typed values survive a refusal — a bare `<form action>` clears them either way.
 */
export function ActionForm({
  action,
  success,
  keep = false,
  className,
  children,
}: {
  action: (fd: FormData) => Promise<Outcome>;
  /** The toast on success. Leave out where the page change already says it. */
  success?: string;
  /** Keep the values after a success too (an edit form, rather than an "add" form). */
  keep?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { notify } = useToast();
  const [pending, start] = useTransition();
  const run = useAction();

  return (
    <form
      className={className}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const form = e.currentTarget;
        const fd = new FormData(form, (e.nativeEvent as SubmitEvent).submitter);
        start(async () => {
          if (!(await run(() => action(fd)))) return;
          if (!keep) form.reset();
          if (success) notify(success);
        });
      }}
    >
      <Busy.Provider value={pending}>{children}</Busy.Provider>
    </form>
  );
}

/**
 * Runs an action and toasts its refusal or failure. Resolves true when it
 * went through. For buttons that call an action directly, inside a transition.
 */
export function useAction() {
  const { notify } = useToast();
  return async (fn: () => Promise<Outcome>) => {
    try {
      const error = refusalOf(await fn());
      if (error) {
        notify(error, "danger");
        return false;
      }
      return true;
    } catch (e) {
      unstable_rethrow(e); // a redirect is a success, not a failure
      console.error(e);
      notify(FAILED, "danger");
      return false;
    }
  };
}

/** True while the enclosing form is submitting, whether an ActionForm or a plain action form. */
export function useBusy() {
  const inActionForm = useContext(Busy);
  const { pending } = useFormStatus();
  return inActionForm || pending;
}

/** The submit button: disabled with a spinner while its form is in flight. */
export function Submit({
  children,
  busyText,
  className = "btn",
}: {
  children: ReactNode;
  /** Replaces the label while busy, e.g. "Saving…". */
  busyText?: string;
  className?: string;
}) {
  const busy = useBusy();
  return (
    <button type="submit" className={className} disabled={busy} aria-busy={busy}>
      {busy && <Spinner />}
      {busy && busyText ? busyText : children}
    </button>
  );
}
