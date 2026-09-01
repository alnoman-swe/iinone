"use client";

import { switchActor } from "@/app/actions";
import { ROLES, parseRoles, type Role } from "@/lib/domain";

export function ActorSwitcher({
  actors,
  current,
  className = "input h-10 min-h-0 w-48 cursor-pointer py-0 text-sm font-semibold",
}: {
  actors: { id: string; name: string; roles: string }[];
  current: string;
  className?: string;
}) {
  // Grouped by the actor's first role so the list reads as an org chart, and
  // every option spells out its roles — you cannot switch to a hat you can't see.
  const byRole = new Map<Role | "NONE", typeof actors>();
  for (const a of actors) {
    const key = parseRoles(a.roles)[0] ?? "NONE";
    byRole.set(key, [...(byRole.get(key) ?? []), a]);
  }
  const groups = [...(Object.keys(ROLES) as Role[]), "NONE" as const]
    .filter((r) => byRole.has(r))
    .map((r) => [r, byRole.get(r)!] as const);

  const label = (roles: string) =>
    parseRoles(roles).map((r) => ROLES[r]).join(" · ") || "No role";

  return (
    <form action={switchActor}>
      <label className="sr-only" htmlFor="actorId">
        Acting as
      </label>
      <select
        id="actorId"
        name="actorId"
        defaultValue={current}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className={className}
      >
        {groups.map(([role, members]) => (
          <optgroup key={role} label={role === "NONE" ? "No role" : ROLES[role]}>
            {members.map((a) => (
              <option key={a.id} value={a.id} title={label(a.roles)}>
                {a.name} — {label(a.roles)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </form>
  );
}
