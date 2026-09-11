"use client";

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
  ShieldCheck,
} from "@/components/icons";

/**
 * The portal's nav. Same spine vocabulary as the register's MainNav, but scoped
 * to one certification: a client navigates within their cycle, never across the
 * register.
 */
const SECTIONS = [
  { slug: "", label: "Overview", icon: Path },
  { slug: "application", label: "Application", icon: ClipboardText },
  { slug: "audits", label: "Audits", icon: ShieldCheck },
  { slug: "findings", label: "Findings", icon: Flag },
  { slug: "appointments", label: "Appointments", icon: CalendarDots },
  { slug: "documents", label: "Documents", icon: FileText },
  { slug: "invoices", label: "Invoices", icon: Receipt },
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

  const hrefOf = (slug: string) => (slug ? `${base}/${slug}` : base);
  const isActive = (slug: string) =>
    slug ? pathname.startsWith(`${base}/${slug}`) : pathname === base;

  return (
    <nav
      aria-label="Your certification"
      // Narrow screens wrap onto a second row rather than hiding items off the
      // edge of a scroll strip nobody can see the end of.
      className={horizontal ? "flex flex-wrap items-center gap-1" : "flex flex-col gap-0.5 px-3"}
    >
      {SECTIONS.map(({ slug, label, icon: Icon }) => {
        const count = badges[slug];
        return (
          <Link
            key={slug}
            href={hrefOf(slug)}
            aria-current={isActive(slug) ? "page" : undefined}
            className={`spine-link ${horizontal ? "shrink-0" : ""}`}
          >
            <Icon
              size={horizontal ? 15 : 16}
              weight={isActive(slug) ? "fill" : "duotone"}
              aria-hidden
            />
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
