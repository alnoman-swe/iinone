"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { ActionResult } from "@/lib/action-result";
import { Req, Spinner } from "@/components/ui";

type Action = (prev: unknown, formData: FormData) => Promise<ActionResult>;

/**
 * One step of the appeals and complaints process. The API decides whether it
 * is allowed; a refusal (an involved handler, a missing referral) is shown
 * beside the button in the words the API gave, with the clause it rests on.
 */
export function CaseStepForm({
  action,
  title,
  lead,
  submit,
  done,
  children,
}: {
  action: Action;
  title: string;
  lead?: ReactNode;
  submit: string;
  /** Shown after a successful submit, for steps that stay on screen. */
  done?: string;
  children: ReactNode;
}) {
  const [state, run, pending] = useActionState(action, null as ActionResult | null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={run} className="space-y-3 p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {lead && <p className="help mt-0.5">{lead}</p>}
      </div>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {submit}
        </button>
        {state?.ok && done && <span className="text-xs text-pen-green">{done}</span>}
      </div>
      {state?.error && (
        <p role="alert" className="text-xs font-medium text-pen-red">
          {state.error}
        </p>
      )}
    </form>
  );
}

/** Recording a case: who raised it, what about. Received is acknowledged automatically. */
export function NewCaseForm({
  action,
  cycle,
}: {
  action: Action;
  cycle: { id: string; label: string } | null;
}) {
  const [state, run, pending] = useActionState(action, null as ActionResult | null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={run} className="grid gap-3 p-4 sm:grid-cols-2">
      {cycle && <input type="hidden" name="cycleId" value={cycle.id} />}
      <label className="block">
        <span className="eyebrow mb-1 block">Type</span>
        <select name="kind" className="input" defaultValue="COMPLAINT">
          <option value="COMPLAINT">Complaint</option>
          <option value="APPEAL">Appeal against a decision</option>
        </select>
      </label>
      <label className="block">
        <span className="eyebrow mb-1 block">Concerning</span>
        <input className="input" disabled value={cycle ? cycle.label : "Not linked yet: link it on the case once known"} />
      </label>
      <label className="block">
        <span className="eyebrow mb-1 block">
          Raised by
          <Req />
        </span>
        <input name="raisedByName" className="input" required placeholder="Name of the person or organisation" />
      </label>
      <label className="block">
        <span className="eyebrow mb-1 block">Their email</span>
        <input name="raisedByEmail" type="email" className="input" placeholder="For the acknowledgement and every update" />
      </label>
      <label className="block sm:col-span-2">
        <span className="eyebrow mb-1 block">
          Subject
          <Req />
        </span>
        <input name="subject" className="input" required maxLength={200} />
      </label>
      <label className="block sm:col-span-2">
        <span className="eyebrow mb-1 block">
          What happened
          <Req />
        </span>
        <textarea name="description" className="input" rows={4} required />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          Record it
        </button>
        <span className="help">An acknowledgement is emailed with its reference when an address is given.</span>
      </div>
      {state?.ok && (
        <p className="text-xs text-pen-green sm:col-span-2">Recorded. It now waits for validation in the register below.</p>
      )}
      {state?.error && (
        <p role="alert" className="text-xs font-medium text-pen-red sm:col-span-2">
          {state.error}
        </p>
      )}
    </form>
  );
}
