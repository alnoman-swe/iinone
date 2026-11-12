"use client";

import { useActionState } from "react";
import { recordPlanAgreement } from "@/app/actions";
import type { ActionResult } from "@/lib/action-result";

/**
 * Agreement obtained outside the portal — a reply email, a call. The "how" is
 * the evidence an assessor will ask for, so it is required.
 */
export function PlanAgreementForm({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState(recordPlanAgreement.bind(null, eventId), null as ActionResult | null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="min-w-64 flex-1">
        <span className="sr-only">How the client agreed</span>
        <input
          name="how"
          required
          className="input"
          placeholder="Agreed outside the portal? Say how, e.g. by email from the MD, 3 November"
        />
      </label>
      <button className="btn btn-quiet btn-sm" type="submit" disabled={pending}>
        Record agreement
      </button>
      {state?.error && (
        <p role="alert" className="w-full text-xs font-medium text-pen-red">
          {state.error}
        </p>
      )}
    </form>
  );
}
