import type { ReactNode } from "react";

/**
 * The public shell. Deliberately outside the `(app)` group so a payer gets no
 * navigation, no actor switcher and no way to wander into the register — the
 * page they were linked to and nothing else.
 */
export default function PayLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface px-4 py-10">
      <div className="w-full max-w-lg">{children}</div>
    </div>
  );
}
