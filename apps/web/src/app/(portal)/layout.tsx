import { redirect } from "next/navigation";

import { currentActor } from "@/lib/session";
import { isClient } from "@iinone/core/portal";

/**
 * The portal's front door. Only the guard and the ground live here — the
 * furniture is in the cycle layout, because every useful portal screen is
 * scoped to one certification.
 */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentActor();
  if (!isClient(actor.roles)) redirect("/register");

  return (
    <div className="min-h-dvh bg-surface text-on-surface">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {children}
    </div>
  );
}
