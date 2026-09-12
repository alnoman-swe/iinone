import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { SignupForm } from "@/components/AuthForms";

export const metadata = { title: "Create a register" };

export default async function SignupPage() {
  await bounceIfSignedIn();

  return (
    <div className="panel px-8 py-8">
      <h1 className="page-title">Create a register</h1>
      <p className="mt-2 text-sm text-muted">
        A certification body of your own: sales board, audit programme, proposals, invoices and the
        client portal, empty and ready.
      </p>
      <div className="mt-6">
        <SignupForm />
      </div>
      <p className="mt-6 border-t border-outline-variant pt-5 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link className="font-semibold text-primary underline" href="/login">
          Sign in
        </Link>
      </p>
    </div>
  );
}
