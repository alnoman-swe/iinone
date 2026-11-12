import Link from "next/link";
import type { ReactNode } from "react";

import { currentActor } from "@/lib/session";
import { canEditSettings, canSignOffTables, canViewSettings } from "@iinone/core/settings-access";
import { Callout } from "@/components/ui";
import { SettingsNav } from "@/components/SettingsNav";

/**
 * Read is staff-wide: an auditor should be able to see which duration tables
 * have been signed off without being able to change one. Write is narrower and
 * is enforced again inside every action, because a Server Action is reachable
 * by POST whether or not this page rendered its form.
 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const actor = await currentActor();

  if (!canViewSettings(actor.roles))
    return (
      <Callout tone="danger" title="Not permitted">
        Configuration is visible to certification body staff only.
      </Callout>
    );

  const readOnly = !canEditSettings(actor.roles);

  return (
    <div className="space-y-5 lg:space-y-6">
      <h1 className="page-title">Settings</h1>
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
        <SettingsNav />
        <div className="min-w-0 flex-1 space-y-6">
          {readOnly &&
            (canSignOffTables(actor.roles) ? (
              <Callout tone="info" title="Read only">
                You can sign off{" "}
                <Link href="/settings/schemes" className="underline">
                  duration tables
                </Link>
                . Everything else is managed by a Certification Administrator.
              </Callout>
            ) : (
              <Callout tone="info" title="Read only">
                Only a Certification Administrator can change settings.
              </Callout>
            ))}
          {children}
        </div>
      </div>
    </div>
  );
}
