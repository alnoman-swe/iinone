"use client";

import { useActionState, useEffect, useState } from "react";
import { clientAnswerPlan } from "@/app/portal-actions";
import type { ActionResult } from "@/lib/action-result";
import { useToast } from "@/components/Toast";
import { Req, Spinner } from "@/components/ui";

/**
 * The client's answer to an audit plan. Agreeing is one press; objecting asks
 * for the reason, because an objection without one cannot be acted on.
 */
export function PortalPlanAnswer({ eventId, objected }: { eventId: string; objected: boolean }) {
  const [state, action, pending] = useActionState(clientAnswerPlan.bind(null, eventId), null as ActionResult | null);
  const [objecting, setObjecting] = useState(false);
  const { notify } = useToast();
  useEffect(() => {
    if (state?.ok) notify("Thank you — your answer has been sent");
  }, [state, notify]);
  return (
    <form action={action} className="mt-3 space-y-2">
      {objecting ? (
        <>
          <label className="block">
            <span className="eyebrow mb-1 block">
              What do you object to, and why?
              <Req />
            </span>
            <textarea
              name="note"
              required
              className="input"
              rows={3}
              placeholder="For example: a member of the team has worked for a competitor; the dates clash with our shutdown."
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn" type="submit" name="answer" value="OBJECT" disabled={pending} aria-busy={pending}>
              {pending && <Spinner />}
              Send objection
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setObjecting(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className="btn" type="submit" name="answer" value="AGREE" disabled={pending} aria-busy={pending}>
            {pending && <Spinner />}
            {objected ? "Agree the plan as it stands" : "Agree the plan"}
          </button>
          <button className="btn btn-quiet" type="button" onClick={() => setObjecting(true)}>
            Object to the plan or a team member
          </button>
        </div>
      )}
      {state?.error && (
        <p role="alert" className="text-xs font-medium text-pen-red">
          {state.error}
        </p>
      )}
    </form>
  );
}
