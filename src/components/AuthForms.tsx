"use client";

import { useActionState } from "react";
import Link from "next/link";

import { forgot, login, setPassword, signup } from "@/app/auth-actions";
import type { ActionResult } from "@/lib/action-result";
import { Callout, Req } from "@/components/ui";

type Result = ActionResult | null;

/** One field, the house way: label above, input below, ids matching. */
function Field({
  id,
  label,
  required,
  help,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; help?: string }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label} {required && <Req />}
      </label>
      <input id={id} name={id} className="input" required={required} {...input} />
      {help && <p className="help mt-1">{help}</p>}
    </div>
  );
}

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button className="btn btn-lg w-full" type="submit" disabled={pending}>
      {pending ? "One moment…" : children}
    </button>
  );
}

export function LoginForm({ next = "" }: { next?: string }) {
  const [state, action, pending] = useActionState(login, null as Result);
  return (
    <form action={action} className="space-y-5">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus />
      <Field id="password" label="Password" type="password" autoComplete="current-password" required />
      <Submit pending={pending}>Sign in</Submit>
      <p className="help text-center">
        <Link className="font-semibold text-primary underline" href="/forgot">
          Forgotten your password?
        </Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState(signup, null as Result);
  return (
    <form action={action} className="space-y-5">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}

      <fieldset className="space-y-4">
        <legend className="eyebrow mb-1">Your certification body</legend>
        <Field id="bodyName" label="Name" required autoComplete="organization" placeholder="GRS Certification" />
        <Field
          id="slug"
          label="Web address"
          help="Letters and numbers. Your public enquiry page lives at /<address>/enquire. Left blank, it is made from the name."
          placeholder="grs"
          pattern="[A-Za-z0-9-]*"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="country" label="Country" autoComplete="country-name" />
          <div>
            <label className="label" htmlFor="currency">
              Currency
            </label>
            <select id="currency" name="currency" className="input" defaultValue="USD">
              {["USD", "EUR", "GBP", "BDT", "INR", "AED"].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="eyebrow mb-1">You</legend>
        <Field id="name" label="Your name" required autoComplete="name" />
        <Field id="email" label="Email" type="email" required autoComplete="email" />
        <Field
          id="password"
          label="Password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          help="At least 8 characters."
        />
      </fieldset>

      <Submit pending={pending}>Create the register</Submit>
      <p className="help">
        You start with every role. Invite colleagues from Settings › People and hand the hats over.
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgot, null as Result);
  if (state?.ok)
    return (
      <Callout tone="success" title="Check your email">
        If that address has an account, a reset link is on its way. It works once and expires in an hour.
      </Callout>
    );
  return (
    <form action={action} className="space-y-5">
      <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus />
      <Submit pending={pending}>Send a reset link</Submit>
    </form>
  );
}

export function SetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(setPassword.bind(null, token), null as Result);
  return (
    <form action={action} className="space-y-5">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}
      <Field
        id="password"
        label="New password"
        type="password"
        required
        minLength={8}
        autoComplete="new-password"
        help="At least 8 characters."
        autoFocus
      />
      <Submit pending={pending}>Set password and sign in</Submit>
    </form>
  );
}
