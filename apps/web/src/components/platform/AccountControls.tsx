"use client";

import { useActionState, useEffect, useState } from "react";
import { reactivateBody, resetUser, signOutUser, suspendBody, type Result } from "@/app/platform-actions";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { CopyLink } from "@/components/CopyLink";
import { useToast } from "@/components/Toast";
import { Lock, Power, User } from "@/components/icons";
import { ActionForm, Submit } from "@/components/ActionForm";
import { Req } from "@/components/ui";

/** Announces an action's outcome as a toast, once per result. */
function useOutcome(state: Result) {
  const { notify } = useToast();
  useEffect(() => {
    if (state?.done) notify(state.done, "success");
    if (state?.error) notify(state.error, "danger");
  }, [state, notify]);
}

export function SuspendControl({ id, name, suspended }: { id: string; name: string; suspended: boolean }) {
  const [state, action, pending] = useActionState(suspendBody, null);
  const [open, setOpen] = useState(false);
  useOutcome(state);

  if (suspended)
    return (
      <ActionForm action={reactivateBody} success="Account reactivated">
        <input type="hidden" name="id" value={id} />
        <Submit>
          <Power size={16} aria-hidden />
          Reactivate account
        </Submit>
      </ActionForm>
    );

  return open ? (
    <form action={action} className="flex w-full max-w-md flex-col gap-2 sm:w-96">
      <input type="hidden" name="id" value={id} />
      <label className="eyebrow" htmlFor="suspend-reason">
        Reason (written to their audit trail)
        <Req />
      </label>
      <textarea id="suspend-reason" name="reason" required rows={2} className="input" placeholder="e.g. Subscription unpaid since September" />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <ConfirmSubmit message={`Suspend ${name}? Everyone in it is signed out at once and cannot sign back in.`}>
          {pending ? "Suspending…" : "Suspend"}
        </ConfirmSubmit>
      </div>
    </form>
  ) : (
    <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>
      <Lock size={16} aria-hidden />
      Suspend account
    </button>
  );
}

/** Reset link, sign out everywhere, sign in as. One row of quiet buttons per person. */
export function UserControls({ id, name, canImpersonate }: { id: string; name: string; canImpersonate: boolean }) {
  const [reset, resetAction, resetting] = useActionState(resetUser, null);
  const [out, outAction] = useActionState(signOutUser, null);
  const { confirm, notify } = useToast();
  useOutcome(reset);
  useOutcome(out);

  // Client-side, like login: the new session cookie has to land in this browser, not on the Next server.
  async function impersonate() {
    if (!(await confirm(`Sign in as ${name}? You will leave the console; sign out to end it. This is logged in their audit trail.`))) return;
    const res = await fetch(`/api/platform/users/${id}/impersonate`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return notify(typeof body.message === "string" ? body.message : "That did not work.", "danger");
    window.location.assign(body.home);
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-1.5">
        <form action={resetAction}>
          <input type="hidden" name="id" value={id} />
          <button className="btn btn-sm btn-quiet" type="submit" disabled={resetting}>
            Reset link
          </button>
        </form>
        <form action={outAction}>
          <input type="hidden" name="id" value={id} />
          <ConfirmSubmit className="btn btn-sm btn-quiet" message={`Sign ${name} out of every device?`}>
            Sign out
          </ConfirmSubmit>
        </form>
        {canImpersonate && (
          <button type="button" className="btn btn-sm btn-quiet" onClick={impersonate}>
            <User size={14} aria-hidden />
            Sign in as
          </button>
        )}
      </div>
      {reset?.url && (
        <div className="w-full max-w-sm">
          <CopyLink url={reset.url} label="Single-use reset link (also emailed)" />
        </div>
      )}
    </div>
  );
}
