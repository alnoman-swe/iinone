"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookMarked,
  Bell,
  CalendarDays,
  Contact,
  Flag,
  Gavel,
  Inbox,
  LayoutTemplate,
  ReceiptText,
  ShieldCheck,
  SlidersHorizontal,
  SquareKanban,
} from "lucide-react";

type NavLink = {
  href: string;
  label: string;
  icon: typeof BookMarked;
  also: string[];
  /** Which count from `badges` this link shows, if any. */
  badge?: "activity";
};

/**
 * Four groups, and the first of them is the point.
 *
 * The registers below it are nouns — files, organisations, visits, money — and
 * a register can only ever tell you what exists. Work, Reviews and Activity are
 * the verbs: what is waiting on you, what needs signing, what changed since you
 * last looked. A product that only has the nouns makes seven different roles
 * share one screen and hunt.
 */
const GROUPS: { label: string; links: NavLink[] }[] = [
  {
    label: "Work",
    links: [
      { href: "/work", label: "My work", icon: Inbox, also: [] },
      { href: "/reviews", label: "Reviews", icon: Gavel, also: [] },
      { href: "/activity", label: "Activity", icon: Bell, also: [], badge: "activity" },
    ],
  },
  {
    label: "Registers",
    links: [
      // `also` lists extra path prefixes a link claims for wayfinding.
      { href: "/register", label: "Certifications", icon: BookMarked, also: ["/cycles"] },
      { href: "/clients", label: "Clients", icon: Contact, also: [] },
      // The surveillance horizon used to be its own destination. It is a
      // forecast of visits, so it belongs beside the real ones.
      { href: "/audits", label: "Audits", icon: ShieldCheck, also: ["/schedule"] },
      { href: "/findings", label: "Findings", icon: Flag, also: [] },
      { href: "/appointments", label: "Diary", icon: CalendarDays, also: [] },
    ],
  },
  {
    label: "Commercial",
    links: [
      { href: "/pipeline", label: "Pipeline", icon: SquareKanban, also: [] },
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

export type NavBadges = { activity?: number };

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

function Badge({ count }: { count: number }) {
  return (
    <span className="ml-auto rounded-full bg-mint-300 px-1.5 py-px text-[0.625rem] font-bold text-spine">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** The spine's nav. `horizontal` is the compact mobile strip. */
export function MainNav({
  horizontal = false,
  badges = {},
}: {
  horizontal?: boolean;
  badges?: NavBadges;
}) {
  const active = useActiveHref();

  if (horizontal)
    return (
      <nav className="flex items-center gap-1 overflow-x-auto">
        {GROUPS.flatMap((g) => g.links).map(({ href, label, icon: Icon, badge }) => {
          const count = badge ? badges[badge] : undefined;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active === href ? "page" : undefined}
              className="spine-link shrink-0"
            >
              <Icon size={15} strokeWidth={2} aria-hidden />
              {label}
              {count ? <Badge count={count} /> : null}
            </Link>
          );
        })}
      </nav>
    );

  return (
    <nav className="flex flex-col gap-6 px-3">
      {GROUPS.map((group) => (
        <div key={group.label}>
          <p className="spine-group mb-2">{group.label}</p>
          <div className="flex flex-col gap-0.5">
            {group.links.map(({ href, label, icon: Icon, badge }) => {
              const count = badge ? badges[badge] : undefined;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active === href ? "page" : undefined}
                  className="spine-link"
                >
                  <Icon size={16} strokeWidth={2} aria-hidden />
                  {label}
                  {count ? <Badge count={count} /> : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
