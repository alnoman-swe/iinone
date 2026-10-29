"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sections of one client's file, ruled like the index of a certification record. */
const TABS = [
  ["", "Overview"],
  ["/cycles", "Certifications"],
  ["/sites", "Sites"],
  ["/appointments", "Appointments"],
  ["/billing", "Billing"],
  ["/activity", "Activity"],
] as const;

export function ClientTabs({ id, counts = {} }: { id: string; counts?: Record<string, number> }) {
  const pathname = usePathname();
  const base = `/clients/${id}`;

  return (
    <nav className="no-print doc-tabs">
      {TABS.map(([suffix, label]) => {
        const href = `${base}${suffix}`;
        const active = suffix === "" ? pathname === href : pathname.startsWith(href);
        const count = counts[suffix];
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className="doc-tab">
            {label}
            {count ? <span className="num ml-1.5 text-xs text-muted">{count}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
