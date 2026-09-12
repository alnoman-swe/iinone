import type { ReactNode } from "react";
import Link from "next/link";

/**
 * The front door's own shell: nothing to navigate, nothing to leak. Whoever is
 * here is not signed in, so it carries the product's mark rather than any
 * certification body's identity.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-surface px-4 py-10 text-on-surface">
      <Link href="/" className="mb-8 flex items-center gap-2.5 outline-offset-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-spine font-display text-[0.6875rem] font-bold tracking-tight text-mint-300">
          IIN
        </span>
        <span className="font-display text-[0.9375rem] font-semibold tracking-tight">IINONE</span>
      </Link>
      <main id="main" className="w-full max-w-md">
        {children}
      </main>
    </div>
  );
}
