"use client";

import { switchActor } from "@/app/actions";
import { ROLES, parseRoles } from "@/lib/domain";

export function ActorSwitcher({
  actors,
  current,
}: {
  actors: { id: string; name: string; roles: string }[];
  current: string;
}) {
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
        className="input w-[220px] text-[13px]"
      >
        {actors.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} — {parseRoles(a.roles).map((r) => ROLES[r]).join(", ")}
          </option>
        ))}
      </select>
    </form>
  );
}
