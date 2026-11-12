"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Buildings,
  CalendarDots,
  ClipboardText,
  FileText,
  Flag,
  Path,
  Receipt,
  Scales,
  ShieldCheck,
} from "@/components/icons";

/**
 * The portal's nav, scoped to one certification: a client navigates within
 * their cycle, never across the register. Same spine vocabulary as MainNav.
 */
const SECTIONS = [
  { slug: "", label: "Overview", icon: Path },
  { slug: "application", label: "Application", icon: ClipboardText },
  { slug: "audits", label: "Audits", icon: ShieldCheck },
  { slug: "findings", label: "Findings", icon: Flag },
  { slug: "appointments", label: "Appointments", icon: CalendarDots },
  { slug: "documents", label: "Documents", icon: FileText },
  { slug: "invoices", label: "Invoices", icon: Receipt },
  { slug: "cases", label: "Appeals & complaints", icon: Scales },
  { slug: "organisation", label: "Your organisation", icon: Buildings },
] as const;

/** Counts shown as pills, so a client sees what is waiting without navigating. */
export type NavBadges = Partial<Record<(typeof SECTIONS)[number]["slug"], number>>;

export function PortalNav({
  cycleId,
  badges = {},
  horizontal = false,
}: {
  cycleId: string;
  badges?: NavBadges;
  horizontal?: boolean;
}) {
  const pathname = usePathname();
  const base = `/portal/${cycleId}`;
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (horizontal) activeRef.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [pathname, horizontal]);

  const hrefOf = (slug: string) => (slug ? `${base}/${slug}` : base);
  const isActive = (slug: string) =>
    slug ? pathname.startsWith(`${base}/${slug}`) : pathname === base;

  return (
    <nav
      aria-label="Your certification"
      // Narrow screens get one scrolling row; the edges fade so it reads as
      // more to see, and the current item is scrolled into view.
      className={
        horizontal
          ? "flex items-center gap-1 overflow-x-auto px-3 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-24px),transparent)] [scrollbar-width:none]"
          : "flex flex-col gap-0.5 px-3"
      }
    >
      {SECTIONS.map(({ slug, label, icon: Icon }) => {
        const count = badges[slug];
        return (
          <Link
            key={slug}
            href={hrefOf(slug)}
            aria-current={isActive(slug) ? "page" : undefined}
            ref={isActive(slug) ? activeRef : undefined}
            className={`spine-link ${horizontal ? "shrink-0 whitespace-nowrap" : ""}`}
          >
            <Icon size={horizontal ? 18 : 22} aria-hidden />
            {label}
            {count ? (
              <span className="ml-auto rounded-full bg-pen-amber px-1.5 py-px text-[0.6875rem] font-bold text-spine">
                {count}
                <span className="sr-only"> waiting on you</span>
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** A client with more than one certification switches between them here. */
export function CycleSwitcher({
  cycles,
  current,
  className,
}: {
  cycles: { id: string; label: string }[];
  current: string;
  className: string;
}) {
  const router = useRouter();
  return (
    <>
      <label className="sr-only" htmlFor="cycleId">
        Certification
      </label>
      <select
        id="cycleId"
        defaultValue={current}
        onChange={(e) => router.push(`/portal/${e.currentTarget.value}`)}
        className={className}
      >
        {cycles.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </>
  );
}
