"use client";

import { useActionState } from "react";
import { submitPublicCase } from "@/app/booking-actions";
import { Callout, Req } from "@/components/ui";

/** The public form. On success it is replaced by the reference, which is also emailed. */
export function PublicCaseForm({ body }: { body: string }) {
  const [state, run, pending] = useActionState(submitPublicCase.bind(null, body), null as { error?: string; reference?: string } | null);

  if (state?.reference)
    return (
      <div className="panel space-y-2 px-6 py-6">
        <h2 className="text-base font-semibold">Thank you, we have received it</h2>
        <p className="text-sm leading-relaxed text-muted">
          {state.reference === "received" ? "It has been recorded." : <>Your reference is <strong className="num text-ink">{state.reference}</strong>.</>}{" "}
          We have emailed you an acknowledgement. Someone who was not involved in the matter will look into it, keep you
          informed, and tell you the outcome.
        </p>
      </div>
    );

  return (
    <form action={run} className="panel">
      <div className="space-y-5 px-6 py-6">
        {state?.error && <Callout tone="danger">{state.error}</Callout>}

        {/* Spam trap. A person never sees it; a bot fills every field. */}
        <div aria-hidden className="hidden">
          <label htmlFor="nickname">Leave this empty</label>
          <input id="nickname" name="nickname" tabIndex={-1} autoComplete="off" />
        </div>

        <fieldset className="space-y-2">
          <legend className="eyebrow mb-1">What would you like to raise?</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="kind" value="COMPLAINT" defaultChecked className="mt-1" />
            <span>
              <strong>A complaint</strong>: about our work, or about an organisation we certify, for example one that
              claims certification it does not hold.
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="kind" value="APPEAL" className="mt-1" />
            <span>
              <strong>An appeal</strong>: a request to reconsider a certification decision we made about your
              organisation.
            </span>
          </label>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="eyebrow mb-1 block">
              Your name <Req />
            </span>
            <input name="raisedByName" className="input" required autoComplete="name" />
          </label>
          <label className="block">
            <span className="eyebrow mb-1 block">
              Your email <Req />
            </span>
            <input name="raisedByEmail" type="email" className="input" required autoComplete="email" />
          </label>
          <label className="block">
            <span className="eyebrow mb-1 block">Organisation concerned</span>
            <input name="organizationName" className="input" placeholder="If it is about a certified organisation" />
          </label>
          <label className="block">
            <span className="eyebrow mb-1 block">Certificate number</span>
            <input name="certificateNumber" className="input" placeholder="If you have it" />
          </label>
        </div>

        <label className="block">
          <span className="eyebrow mb-1 block">
            Subject <Req />
          </span>
          <input name="subject" className="input" required maxLength={200} />
        </label>
        <label className="block">
          <span className="eyebrow mb-1 block">
            What happened <Req />
          </span>
          <textarea name="description" className="input" rows={6} required />
        </label>

        <p className="help">
          We keep what you tell us confidential. Whether a complaint and its outcome are ever made public is agreed with
          you first.
        </p>
        <button className="btn" type="submit" disabled={pending}>
          Send
        </button>
      </div>
    </form>
  );
}
