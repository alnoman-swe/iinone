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
    <nav className="no-print flex gap-2 overflow-x-auto rounded-full bg-surface-container p-2">
      {TABS.map(([suffix, label]) => {
        const href = `${base}${suffix}`;
        const active = suffix === "" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-full px-5 py-2.5 text-sm font-medium transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] active:scale-95 ${
              active
                ? "bg-primary text-on-primary shadow-sm"
                : "text-on-surface-variant hover:bg-primary/10 hover:text-on-surface"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
