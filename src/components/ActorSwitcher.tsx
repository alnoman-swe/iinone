"use client";

import { switchActor } from "@/app/actions";

export function ActorSwitcher({
  actors,
  current,
  className = "input h-10 min-h-0 w-48 cursor-pointer py-0 text-sm font-semibold",
}: {
  actors: { id: string; name: string; roles: string }[];
  current: string;
  className?: string;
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
        className={className}
      >
        {actors.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </form>
  );
}
