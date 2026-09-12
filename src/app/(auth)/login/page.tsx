import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { LoginForm } from "@/components/AuthForms";
import { DevLogin } from "@/components/DevLogin";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await bounceIfSignedIn();
  const { next } = await searchParams;

  return (
    <div className="panel px-8 py-8">
      <h1 className="page-title">Sign in</h1>
      <p className="mt-2 text-sm text-muted">To your certification register, or your client portal.</p>
      <div className="mt-6">
        <LoginForm next={typeof next === "string" ? next : ""} />
      </div>
      <p className="mt-6 border-t border-outline-variant pt-5 text-center text-sm text-muted">
        New certification body?{" "}
        <Link className="font-semibold text-primary underline" href="/signup">
          Create a register
        </Link>
      </p>
      <DevLogin />
    </div>
  );
}
