"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookMarked,
  CalendarClock,
  CalendarDays,
  Contact,
  Flag,
  ReceiptText,
  LayoutTemplate,
  SlidersHorizontal,
  SquareKanban,
} from "lucide-react";

type NavLink = {
  href: string;
  label: string;
  icon: typeof BookMarked;
  also: string[];
};

const GROUPS: { label: string; links: NavLink[] }[] = [
  {
    label: "Operations",
    links: [
      // `also` lists extra path prefixes a link claims for wayfinding.
      { href: "/register", label: "Register", icon: BookMarked, also: ["/cycles"] },
      { href: "/pipeline", label: "Pipeline", icon: SquareKanban, also: [] },
      { href: "/clients", label: "Clients", icon: Contact, also: [] },
      { href: "/appointments", label: "Appointments", icon: CalendarDays, also: [] },
      { href: "/schedule", label: "Surveillance", icon: CalendarClock, also: [] },
      { href: "/findings", label: "Findings", icon: Flag, also: [] },
      { href: "/invoices", label: "Receivables", icon: ReceiptText, also: [] },
    ],
  },
  {
    label: "Configuration",
    links: [
      { href: "/forms", label: "Templates", icon: LayoutTemplate, also: [] },
      { href: "/settings", label: "Settings", icon: SlidersHorizontal, also: [] },
    ],
  },
];

function useActiveHref() {
  const pathname = usePathname();
  // Longest matching prefix wins, so /cycles beats /register.
  let best = "";
  for (const g of GROUPS)
    for (const l of g.links)
      for (const p of [l.href, ...l.also])
        if ((pathname === p || pathname.startsWith(p + "/")) && p.length > best.length)
          best = l.href;
  return best;
}

/** The spine's nav. `horizontal` is the compact mobile strip. */
export function MainNav({ horizontal = false }: { horizontal?: boolean }) {
  const active = useActiveHref();

  if (horizontal)
    return (
      <nav className="flex items-center gap-1 overflow-x-auto">
        {GROUPS.flatMap((g) => g.links).map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={active === href ? "page" : undefined}
            className="spine-link shrink-0"
          >
            <Icon size={15} strokeWidth={2} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
    );

  return (
    <nav className="flex flex-col gap-6 px-3">
      {GROUPS.map((group) => (
        <div key={group.label}>
          <p className="spine-group mb-2">{group.label}</p>
          <div className="flex flex-col gap-0.5">
            {group.links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={active === href ? "page" : undefined}
                className="spine-link"
              >
                <Icon size={16} strokeWidth={2} aria-hidden />
                {label}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
