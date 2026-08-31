"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/register", "Register"],
  ["/pipeline", "Pipeline"],
  ["/schedule", "Surveillance"],
  ["/findings", "Findings"],
  ["/forms", "Templates"],
] as const;

export function MainNav() {
  const pathname = usePathname();

  return (
    <nav className="flex items-center gap-1 overflow-x-auto">
      {LINKS.map(([href, label]) => {
        const active = href === "/register" ? pathname === "/register" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors duration-150 ${
              active
                ? "bg-secondary-container text-on-secondary-container"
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
