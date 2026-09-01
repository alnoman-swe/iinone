"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["", "Overview"],
  ["/documents", "Documents"],
  ["/apr", "Audit programme"],
  ["/proposal", "Proposal"],
  ["/invoices", "Invoices"],
  ["/audits", "Audits & findings"],
  ["/certificate", "Certificate"],
] as const;

export function CycleTabs({ id }: { id: string }) {
  const pathname = usePathname();
  const base = `/cycles/${id}`;

  return (
    <nav className="no-print doc-tabs">
      {TABS.map(([suffix, label]) => {
        const href = `${base}${suffix}`;
        const active = suffix === "" ? pathname === href : pathname.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined} className="doc-tab">
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
