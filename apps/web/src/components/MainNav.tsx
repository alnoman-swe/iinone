"use client";

import { useEffect, useRef } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AddressBook,
  Award,
  CalendarDots,
  Certificate,
  Flag,
  Gavel,
  Kanban,
  Layout,
  Receipt,
  Scales,
  ShieldCheck,
  SlidersHorizontal,
  Tray,
  Wallet,
  type Icon,
} from "@/components/icons";

type NavLink = {
  href: string;
  label: string;
  icon: Icon;
  also: string[];
};

/**
 * Four groups, and the first of them is the point.
 *
 * The registers below it are nouns — files, organisations, visits, money — and
 * a register can only ever tell you what exists. Work and Reviews are the
 * verbs: what is waiting on you, what needs signing. A product that only has
 * the nouns makes seven different roles share one screen and hunt. What changed
 * since you last looked is the bell in the chrome, not a fourth destination.
 */
const GROUPS: { label: string; links: NavLink[] }[] = [
  {
    label: "Work",
    links: [
      { href: "/work", label: "My work", icon: Tray, also: [] },
      { href: "/reviews", label: "Reviews", icon: Gavel, also: [] },
      { href: "/cases", label: "Appeals & complaints", icon: Scales, also: [] },
    ],
  },
  {
    label: "Registers",
    links: [
      // `also` lists extra path prefixes a link claims for wayfinding.
      { href: "/register", label: "Certifications", icon: Certificate, also: ["/cycles"] },
      { href: "/clients", label: "Clients", icon: AddressBook, also: [] },
      // The surveillance horizon used to be its own destination. It is a
      // forecast of visits, so it belongs beside the real ones.
      { href: "/audits", label: "Audits", icon: ShieldCheck, also: ["/schedule"] },
      { href: "/findings", label: "Findings", icon: Flag, also: [] },
      { href: "/appointments", label: "Diary", icon: CalendarDots, also: [] },
      // Who may audit or review what, and the evidence behind it (ISO 17021-1 §7).
      { href: "/competence", label: "Competence", icon: Award, also: [] },
    ],
  },
  {
    label: "Commercial",
    links: [
      { href: "/pipeline", label: "Pipeline", icon: Kanban, also: [] },
      { href: "/invoices", label: "Receivables", icon: Receipt, also: [] },
      { href: "/payouts", label: "Payouts", icon: Wallet, also: [] },
    ],
  },
  {
    label: "Configuration",
    links: [
      { href: "/forms", label: "Templates", icon: Layout, also: [] },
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
  const activeRef = useRef<HTMLAnchorElement>(null);
  // The strip scrolls sideways; keep the current section in view.
  useEffect(() => {
    if (horizontal) activeRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [active, horizontal]);

  if (horizontal)
    return (
      <nav className="flex items-center gap-1 overflow-x-auto px-3 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-24px),transparent)] [scrollbar-width:none]">
        {GROUPS.flatMap((g) => g.links).map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            ref={active === href ? activeRef : undefined}
            aria-current={active === href ? "page" : undefined}
            className="spine-link shrink-0 whitespace-nowrap"
          >
            <Icon size={18} aria-hidden />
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
                <Icon size={22} aria-hidden />
                {label}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
