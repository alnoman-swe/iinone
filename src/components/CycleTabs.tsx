"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["", "Overview"],
  ["/application", "Application"],
  ["/apr", "Audit programme"],
  ["/proposal", "Proposal"],
  ["/audits", "Audits & findings"],
  ["/certificate", "Certificate"],
] as const;

export function CycleTabs({ id }: { id: string }) {
  const pathname = usePathname();
  const base = `/cycles/${id}`;

  return (
    <nav className="no-print flex gap-px overflow-x-auto border-b border-rule">
      {TABS.map(([suffix, label]) => {
        const href = `${base}${suffix}`;
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2 text-[13px] ${
              active
                ? "border-ink font-medium text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
