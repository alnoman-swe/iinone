"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Buildings, Gauge, Users } from "@/components/icons";

const LINKS = [
  { href: "/platform", label: "Overview", icon: Gauge },
  { href: "/platform/tenants", label: "Tenants", icon: Buildings },
  { href: "/platform/users", label: "People", icon: Users },
];

export function PlatformNav({ horizontal = false }: { horizontal?: boolean }) {
  const path = usePathname();
  const active = (href: string) => (href === "/platform" ? path === href : path.startsWith(href));
  return (
    <nav aria-label="Platform" className={horizontal ? "flex gap-1 overflow-x-auto" : "space-y-0.5 px-3"}>
      {LINKS.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} className="pc-nav-link" aria-current={active(href) ? "page" : undefined}>
          <Icon size={18} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}
