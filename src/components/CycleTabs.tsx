"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["", "Overview"],
  ["/documents", "Documents"],
  ["/apr", "Audit programme"],
  ["/proposal", "Proposal"],
  ["/audits", "Audits & findings"],
  ["/certificate", "Certificate"],
] as const;

export function CycleTabs({ id }: { id: string }) {
  const pathname = usePathname();
  const base = `/cycles/${id}`;

  return (
    <nav className="no-print flex gap-1 overflow-x-auto rounded-xl border border-outline-variant bg-surface-container p-1.5">
      {TABS.map(([suffix, label]) => {
        const href = `${base}${suffix}`;
        const active = suffix === "" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold transition-colors duration-150 ${
              active
                ? "bg-primary text-on-primary"
                : "text-on-surface-variant hover:bg-charcoal-100 hover:text-on-surface"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
