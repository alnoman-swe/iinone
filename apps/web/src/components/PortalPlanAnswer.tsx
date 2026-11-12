"use client";

import { useActionState, useState } from "react";
import { clientAnswerPlan } from "@/app/portal-actions";
import type { ActionResult } from "@/lib/action-result";

/**
 * The client's answer to an audit plan. Agreeing is one press; objecting asks
 * for the reason, because an objection without one cannot be acted on.
 */
export function PortalPlanAnswer({ eventId, objected }: { eventId: string; objected: boolean }) {
  const [state, action, pending] = useActionState(clientAnswerPlan.bind(null, eventId), null as ActionResult | null);
  const [objecting, setObjecting] = useState(false);
  return (
    <form action={action} className="mt-3 space-y-2">
      {objecting ? (
        <>
          <label className="block">
            <span className="eyebrow mb-1 block">What do you object to, and why?</span>
            <textarea
              name="note"
              required
              className="input"
              rows={3}
              placeholder="For example: a member of the team has worked for a competitor; the dates clash with our shutdown."
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn" type="submit" name="answer" value="OBJECT" disabled={pending}>
              Send objection
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setObjecting(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button className="btn" type="submit" name="answer" value="AGREE" disabled={pending}>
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
