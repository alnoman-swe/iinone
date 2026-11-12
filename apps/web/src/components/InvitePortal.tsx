"use client";

import { useActionState } from "react";

import { inviteClientUser } from "@/app/client-actions";
import type { ActionResult } from "@/lib/action-result";
import { Callout, Spinner } from "@/components/ui";

/** One button, one refusal. Success redirects to the new person's page. */
export function InvitePortal({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(
    inviteClientUser.bind(null, organizationId),
    null as ActionResult | null,
  );
  return (
    <form action={action} className="mt-3 space-y-3">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}
      <button className="btn btn-sm" type="submit" disabled={pending} aria-busy={pending}>
        {pending && <Spinner />}
        {pending ? "Inviting…" : "Invite to the portal"}
      </button>
    </form>
  );
}
