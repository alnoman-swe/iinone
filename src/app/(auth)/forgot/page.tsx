import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { ForgotForm } from "@/components/AuthForms";

export const metadata = { title: "Reset password" };

export default async function ForgotPage() {
  await bounceIfSignedIn();

  return (
    <div>
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-2 text-sm text-muted">We will email you a reset link.</p>
      <div className="mt-8">
        <ForgotForm />
      </div>
      <p className="mt-8 text-center text-sm text-muted">
        <Link className="font-semibold text-primary hover:underline" href="/login">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
