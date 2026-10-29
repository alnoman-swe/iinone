"use client";

import { useActionState, useState } from "react";
import Link from "next/link";

import type { ActionResult } from "@/lib/action-result";
import { Callout } from "@/components/ui";

type Result = ActionResult | null;

/**
 * Posts to the API from the browser, so the session cookie it sets lands here
 * (through the /api rewrite). On success, a full load to `next` or the
 * person's home, so every server component renders with the new cookie.
 */
async function enter(path: string, body: unknown, next = ""): Promise<Result> {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const { message } = await res.json().catch(() => ({}));
    return { error: typeof message === "string" ? message : "Something went wrong. Try again." };
  }
  if (res.status === 204) return { ok: true };
  const { home } = (await res.json()) as { home: string };
  window.location.assign(next.startsWith("/") && !next.startsWith("//") ? next : home);
  return null;
}

const form = (fd: FormData) => Object.fromEntries(fd);

/** One field, the house way: label above, input below, ids matching. Passwords get a show/hide toggle. */
function Field({
  id,
  label,
  required,
  help,
  type,
  ...input
}: React.InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  help?: string;
}) {
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={id}
          className={isPassword ? "input pr-16" : "input"}
          type={isPassword && shown ? "text" : type}
          required={required}
          aria-describedby={help ? `${id}-help` : undefined}
          {...input}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            className="absolute inset-y-1 right-1 rounded-md px-3 text-xs font-semibold text-muted hover:bg-surface-variant hover:text-on-surface"
          >
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {help && (
        <p id={`${id}-help`} className="help mt-1.5">
          {help}
        </p>
      )}
    </div>
  );
}

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button className="btn btn-lg w-full" type="submit" disabled={pending}>
      {pending ? "Please wait…" : children}
    </button>
  );
}

export function LoginForm({ next = "" }: { next?: string }) {
  const [state, action, pending] = useActionState(
    (_: Result, fd: FormData) =>
      enter("/auth/login", { email: fd.get("email"), password: fd.get("password") }, String(fd.get("next") ?? "")),
    null as Result,
  );
  return (
    <form action={action} className="space-y-5">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field id="email" label="Email" type="email" autoComplete="email" required autoFocus />
      <div>
        <Field id="password" label="Password" type="password" autoComplete="current-password" required />
        <div className="mt-2 flex justify-end">
          <Link className="text-sm font-medium text-muted transition-colors hover:text-primary" href="/forgot">
            Forgot your password?
          </Link>
        </div>
      </div>
      <Submit pending={pending}>Sign in</Submit>
    </form>
  );
}

const CURRENCIES = [
  ["USD", "US dollar"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
  ["BDT", "Bangladeshi taka"],
  ["INR", "Indian rupee"],
  ["AED", "UAE dirham"],
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-4 text-sm font-semibold text-on-surface">{title}</legend>
      {children}
    </fieldset>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState((_: Result, fd: FormData) => enter("/auth/signup", form(fd)), null as Result);
  return (
    <form action={action} className="space-y-7">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}

      <Section title="Your certification body">
        <Field id="bodyName" label="Name" required autoComplete="organization" placeholder="GRS Certification" autoFocus />
        <div>
          <label className="label" htmlFor="slug">
            Web address <span className="font-normal text-muted">(optional)</span>
          </label>
          <div className="input flex items-center gap-0 p-0 focus-within:border-primary focus-within:shadow-[0_0_0_2px_var(--color-surface-container),0_0_0_4px_var(--color-iris-400)]">
            <span className="pl-3.5 text-muted select-none">/</span>
            <input
              id="slug"
              name="slug"
              placeholder="grs"
              pattern="[A-Za-z0-9-]*"
              title="Letters, numbers and hyphens"
              className="min-w-0 flex-1 bg-transparent py-2.5 pr-1 pl-0.5 outline-none placeholder:text-charcoal-500"
            />
            <span className="pr-3.5 text-sm text-muted select-none">/enquire</span>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="country" label="Country" autoComplete="country-name" placeholder="Bangladesh" />
          <div>
            <label className="label" htmlFor="currency">
              Currency
            </label>
            <div className="relative">
              <select id="currency" name="currency" className="input appearance-none pr-10" defaultValue="USD">
                {CURRENCIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-muted"
              >
                <path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Your account">
        <Field id="name" label="Full name" required autoComplete="name" />
        <Field id="email" label="Work email" type="email" required autoComplete="email" />
        <Field
          id="password"
          label="Password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="8+ characters"
        />
      </Section>

      <Submit pending={pending}>Create account</Submit>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState((_: Result, fd: FormData) => enter("/auth/forgot", form(fd)), null as Result);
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
  const [state, action, pending] = useActionState(
    (_: Result, fd: FormData) => enter("/auth/set-password", { token, password: fd.get("password") }),
    null as Result,
  );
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

/** Development only: one-click sign-in as someone. The API refuses it outside development. */
export function DevLoginButton({ userId, children }: { userId: string; children: React.ReactNode }) {
  return (
    <form action={() => enter("/auth/dev/login", { userId }).then(() => {})}>
      <button
        type="submit"
        className="flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-cream-200"
      >
        {children}
      </button>
    </form>
  );
}
