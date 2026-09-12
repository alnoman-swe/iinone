import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { ForgotForm } from "@/components/AuthForms";

export const metadata = { title: "Reset password" };

export default async function ForgotPage() {
  await bounceIfSignedIn();

  return (
    <div className="panel px-8 py-8">
      <h1 className="page-title">Reset your password</h1>
      <p className="mt-2 text-sm text-muted">Enter your email and we will send a link to choose a new one.</p>
      <div className="mt-6">
        <ForgotForm />
      </div>
      <p className="mt-6 border-t border-outline-variant pt-5 text-center text-sm text-muted">
        <Link className="font-semibold text-primary underline" href="/login">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
