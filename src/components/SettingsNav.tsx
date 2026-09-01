"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, CreditCard, Receipt, Ruler, Users } from "lucide-react";

const LINKS = [
  { href: "/settings/body", label: "Certification body", icon: Building2, hint: "Identity and accreditation" },
  { href: "/settings/billing", label: "Billing", icon: CreditCard, hint: "Currency, terms, reminders" },
  { href: "/settings/fees", label: "Fee book", icon: Receipt, hint: "Rates that seed every APR" },
  { href: "/settings/schemes", label: "Duration tables", icon: Ruler, hint: "IAF tables and sign-off" },
  { href: "/settings/people", label: "People", icon: Users, hint: "Roles and impartiality" },
];

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav className="shrink-0 lg:w-60">
      <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        {LINKS.map(({ href, label, icon: Icon, hint }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-start gap-2.5 rounded-lg px-3 py-2.5 transition-colors duration-150 ${
                  active
                    ? "bg-secondary-container text-on-secondary-container"
                    : "text-on-surface-variant hover:bg-surface-container-low hover:text-ink"
                }`}
              >
                <Icon size={16} strokeWidth={2} aria-hidden className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium leading-tight">{label}</span>
                  <span className="mt-0.5 hidden text-xs text-muted lg:block">{hint}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
