import Link from "next/link";

import { bounceIfSignedIn } from "@/app/auth-actions";
import { LoginForm } from "@/components/AuthForms";
import { DevLogin } from "@/components/DevLogin";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await bounceIfSignedIn();
  const { next } = await searchParams;

  return (
    <div>
      <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight">Welcome back</h1>
      <div className="mt-8">
        <LoginForm next={typeof next === "string" ? next : ""} />
      </div>
      <p className="mt-8 text-center text-sm text-muted">
        No account?{" "}
        <Link className="font-semibold text-primary hover:underline" href="/signup">
          Create one
        </Link>
      </p>
      <DevLogin />
    </div>
  );
}
