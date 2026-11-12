"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useState, type ReactNode } from "react";

import type { ActionResult } from "@/lib/action-result";
import { useToast } from "@/components/Toast";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

const FormState = createContext<{ dirty: boolean; pending: boolean; error?: string }>({ dirty: false, pending: false });

/**
 * Every settings form, wired the same way: a save toasts, a refusal sits beside
 * the button (or toasts, for a form with no SaveBar), and editing any field
 * marks the form unsaved until the next successful save.
 *
 * Submitted through onSubmit rather than `action=` on purpose: React resets a
 * form after an action, which would wipe what someone typed when a save is
 * refused. On success the server re-renders the saved values anyway.
 */
export function SettingsForm({
  action,
  success = "Changes saved",
  className,
  children,
}: {
  action: Action;
  success?: string;
  className?: string;
  children: ReactNode;
}) {
  const [dirty, setDirty] = useState(false);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult | null, fd: FormData) => {
    const result = await action(prev, fd);
    if (result.saved) setDirty(false);
    return result;
  }, null);
  const { notify } = useToast();

  useEffect(() => {
    if (state?.saved) notify(success);
    else if (state?.error) notify(state.error, "danger");
  }, [state, notify, success]);

  return (
    <FormState.Provider value={{ dirty, pending, error: state?.error }}>
      <form
        className={className}
        onInput={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => formAction(fd));
        }}
      >
        {children}
      </form>
    </FormState.Provider>
  );
}

/** A submit button that knows its form is posting. */
export function Submit({ children, className = "btn" }: { children: ReactNode; className?: string }) {
  const { pending } = useContext(FormState);
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending && <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

/** Save always sits at the foot of the panel, on the right, so it never moves between screens. */
export function SaveBar({ label = "Save changes", note }: { label?: string; note?: string }) {
  const { dirty, error } = useContext(FormState);
  return (
    <div className="flex flex-col-reverse gap-3 border-t border-outline-variant px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
      <p role="status" className={`text-xs sm:mr-auto ${error ? "text-error" : dirty ? "text-pen-amber" : "text-muted"}`}>
        {error ?? (dirty ? "Unsaved changes" : note)}
      </p>
      <Submit className="btn w-full sm:w-auto">{label}</Submit>
    </div>
  );
}
