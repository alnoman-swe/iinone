"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  CalendarDays,
  ClipboardList,
  FileText,
  Flag,
  Receipt,
  Route,
  ShieldCheck,
} from "lucide-react";

/**
 * The portal's nav. Same spine vocabulary as the register's MainNav, but scoped
 * to one certification: a client navigates within their cycle, never across the
 * register.
 */
const SECTIONS = [
  { slug: "", label: "Overview", icon: Route },
  { slug: "application", label: "Application", icon: ClipboardList },
  { slug: "audits", label: "Audits", icon: ShieldCheck },
  { slug: "findings", label: "Findings", icon: Flag },
  { slug: "appointments", label: "Appointments", icon: CalendarDays },
  { slug: "documents", label: "Documents", icon: FileText },
  { slug: "invoices", label: "Invoices", icon: Receipt },
  { slug: "organisation", label: "Your organisation", icon: Building2 },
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
    <nav className={horizontal ? "flex items-center gap-1 overflow-x-auto" : "flex flex-col gap-0.5 px-3"}>
      {SECTIONS.map(({ slug, label, icon: Icon }) => {
        const count = badges[slug];
        return (
          <Link
            key={slug}
            href={hrefOf(slug)}
            aria-current={isActive(slug) ? "page" : undefined}
            className={`spine-link ${horizontal ? "shrink-0" : ""}`}
          >
            <Icon size={horizontal ? 15 : 16} strokeWidth={2} aria-hidden />
            {label}
            {count ? (
              <span className="ml-auto rounded-full bg-pen-amber px-1.5 py-px text-[0.6875rem] font-bold text-spine">
                {count}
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
  return (
    <>
      <label className="sr-only" htmlFor="cycleId">
        Certification
      </label>
      <select
        id="cycleId"
        defaultValue={current}
        onChange={(e) => {
          window.location.href = `/portal/${e.currentTarget.value}`;
        }}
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
