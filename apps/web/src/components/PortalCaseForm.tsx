"use client";

import { useActionState, useEffect, useRef } from "react";
import { clientRaiseCase } from "@/app/portal-actions";
import type { ActionResult } from "@/lib/action-result";
import { Req, Spinner } from "@/components/ui";

/** Raising an appeal or complaint. The reference comes back at once, and by email. */
export function PortalCaseForm({ cycleId }: { cycleId: string }) {
  const [state, run, pending] = useActionState(clientRaiseCase.bind(null, cycleId), null as ActionResult | null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={run} className="space-y-3 p-6">
      <fieldset className="space-y-2">
        <legend className="eyebrow mb-1">What would you like to raise?</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="kind" value="APPEAL" defaultChecked className="mt-1" />
          <span>
            <strong>An appeal</strong>: you ask us to reconsider a decision we made about your certification, such as a
            nonconformity, a refusal or a suspension.
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="kind" value="COMPLAINT" className="mt-1" />
          <span>
            <strong>A complaint</strong>: you are unhappy with how we, our auditors or our staff have worked.
          </span>
        </label>
      </fieldset>
      <label className="block">
        <span className="eyebrow mb-1 block">
          Subject
          <Req />
        </span>
        <input name="subject" className="input" required maxLength={200} placeholder="e.g. Major nonconformity S2-01" />
      </label>
      <label className="block">
        <span className="eyebrow mb-1 block">
          Tell us what happened, and what you would like us to do
          <Req />
        </span>
        <textarea name="description" className="input" rows={5} required />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          Send
        </button>
      </div>
      {state?.ok && state.created && (
        <p role="status" className="text-sm text-pen-green">
          Received as {state.created}. We have emailed you an acknowledgement and will keep you informed.
        </p>
      )}
      {state?.error && (
        <p role="alert" className="text-xs font-medium text-pen-red">
          {state.error}
        </p>
      )}
    </form>
  );
}
