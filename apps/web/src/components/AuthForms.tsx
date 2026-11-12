"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";

import type { ActionResult } from "@/lib/action-result";
import { Callout, Spinner } from "@/components/ui";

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
    <button className="btn btn-lg w-full" type="submit" disabled={pending} aria-busy={pending}>
      {pending && <Spinner />}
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

const slugify = (v: string) =>
  v
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** Typing is forgiving: spaces and stray characters become hyphens as you go, so the pattern never bites. */
const tidySlug = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-/, "").slice(0, 40);

type SlugCheck = { slug: string; available: boolean };

function SlugField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [check, setCheck] = useState<SlugCheck | null>(null);
  const slug = slugify(value);

  useEffect(() => {
    if (!slug) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/auth/slug/${encodeURIComponent(slug)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<SlugCheck>) : null))
        .then((c) => c && setCheck(c))
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [slug]);

  const status = !slug ? "empty" : check?.slug !== slug ? "checking" : check.available ? "ok" : "taken";
  const suggestion = `${slug.slice(0, 37)}-${new Date().getFullYear() % 100}`;
  const ring =
    status === "taken"
      ? "border-error focus-within:border-error"
      : status === "ok"
        ? "border-success/60 focus-within:border-primary"
        : "focus-within:border-primary";

  return (
    <div>
      <label className="label" htmlFor="slug">
        Public page address
      </label>
      <div
        className={`input flex items-stretch gap-0 overflow-hidden p-0 transition-colors focus-within:shadow-[0_0_0_2px_var(--color-surface-container),0_0_0_4px_var(--color-iris-400)] ${ring}`}
      >
        <input
          id="slug"
          name="slug"
          placeholder="your-company"
          value={value}
          onChange={(e) => onChange(tidySlug(e.target.value))}
          onBlur={() => onChange(slug)}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="slug-status"
          aria-invalid={status === "taken"}
          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-medium shadow-none! outline-none placeholder:font-normal placeholder:text-charcoal-500"
        />
        <span className="flex w-10 items-center justify-center" aria-hidden>
          {status === "checking" && (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-charcoal-300 border-t-primary" />
          )}
          {status === "ok" && (
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-success">
              <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {status === "taken" && (
            <svg viewBox="0 0 16 16" className="h-4 w-4 text-error">
              <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
            </svg>
          )}
        </span>
      </div>
      <p id="slug-status" className="help mt-1.5 min-h-5" aria-live="polite">
        {status === "taken" ? (
          <span className="text-error">
            Already taken.{" "}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => onChange(suggestion)}>
              Use {suggestion}
            </button>
          </span>
        ) : status === "ok" ? (
          <span className="text-success">Available</span>
        ) : (
          "Where clients send enquiries and book audits. Filled in from your name."
        )}
      </p>
    </div>
  );
}

/** Length and variety, scored 0–4. A nudge, not a rule: the API only enforces 8+. */
function strength(pw: string) {
  if (pw.length < 8) return 0;
  return Math.min(4, 1 + Number(pw.length >= 12) + Number(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw)) + Number(/[^A-Za-z0-9]/.test(pw)));
}
const STRENGTH = ["Too short", "Weak", "Fair", "Good", "Strong"];
const STRENGTH_TONE = ["bg-error", "bg-error", "bg-warning", "bg-success", "bg-success"];

function PasswordMeter({ value }: { value: string }) {
  const score = strength(value);
  if (!value) return null;
  return (
    <div className="mt-2 flex items-center gap-3" aria-live="polite">
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= Math.max(score, 1) ? STRENGTH_TONE[score] : "bg-charcoal-200"}`}
          />
        ))}
      </div>
      <span className="w-16 text-right text-xs font-medium text-muted">{STRENGTH[score]}</span>
    </div>
  );
}

export function SignupForm() {
  const [state, action, pending] = useActionState((_: Result, fd: FormData) => enter("/auth/signup", form(fd)), null as Result);
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [password, setPassword] = useState("");
  return (
    <form action={action} className="space-y-7">
      {state?.error && <Callout tone="danger">{state.error}</Callout>}

      <Section title="Your certification body">
        <Field
          id="bodyName"
          label="Name"
          required
          autoComplete="organization"
          placeholder="GRS Certification"
          autoFocus
          onChange={(e) => !slugEdited && setSlug(slugify(e.target.value.replace(/\bcertification\b/i, "")))}
        />
        <SlugField
          value={slug}
          onChange={(v) => {
            setSlugEdited(true);
            setSlug(v);
          }}
        />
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
          onChange={(e) => setPassword(e.target.value)}
        />
        <PasswordMeter value={password} />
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
