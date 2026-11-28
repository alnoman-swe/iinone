import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { SignupForm } from "@/components/AuthForms";
import { CURRENCIES } from "@/lib/currencies";

export const metadata = { title: "Create a register" };

export default async function SignupPage() {
  await bounceIfSignedIn();

  return (
    <div>
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight">Create your register</h1>
      <p className="mt-2 text-sm text-muted">Set up your certification body now. You can invite auditors and staff once you are in.</p>
      <div className="mt-8">
        <SignupForm currencies={CURRENCIES} />
      </div>
      <p className="mt-8 text-center text-sm text-muted">
        Have an account?{" "}
        <Link className="font-semibold text-primary hover:underline" href="/login">
          Sign in
        </Link>
      </p>
    </div>
  );
}
