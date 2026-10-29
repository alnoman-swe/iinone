import Link from "next/link";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { canEditSettings } from "@/lib/settings-access";
import { ROLES, parseRoles } from "@iinone/core/domain";
import { createUser } from "@/app/settings-actions";
import { Text } from "@/components/SettingsUI";
import { Callout, Empty, Tag } from "@/components/ui";

export const metadata = { title: "People" };

export default async function PeoplePage() {
  const [users, organizations, actor] = await Promise.all([
    prisma.user.findMany({
      orderBy: { name: "asc" },
      include: { organization: true, _count: { select: { teamRoles: true, reviews: true } } },
    }),
    prisma.organization.findMany({ orderBy: { name: "asc" } }),
    currentActor(),
  ]);
  const editable = canEditSettings(actor.roles);

  const staff = users.filter((u) => !parseRoles(u.roles).includes("CLIENT"));
  const clients = users.filter((u) => parseRoles(u.roles).includes("CLIENT"));

  const row = (u: (typeof users)[number]) => {
    const roles = parseRoles(u.roles);
    return (
      <li key={u.id}>
        <Link
          href={`/settings/people/${u.id}`}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 transition-colors duration-150 hover:bg-cream-200"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{u.name}</p>
            <p className="help mt-0.5">
              {u.email}
              {u.organization && ` · scoped to ${u.organization.name}`}
            </p>
          </div>
          {roles.length === 0 ? (
            <Tag pen="red">No roles — cannot act</Tag>
          ) : (
            roles.map((r) => (
              <Tag key={r} pen="muted">
                {ROLES[r]}
              </Tag>
            ))
          )}
        </Link>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Certification body staff</h2>
          <span className="stamp">{staff.length} people</span>
        </div>
        {staff.length === 0 ? <Empty>Nobody yet.</Empty> : <ul className="divide-y divide-outline-variant">{staff.map(row)}</ul>}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Client users</h2>
          <span className="stamp">{clients.length} people</span>
        </div>
        {clients.length === 0 ? (
          <Empty>No client portal users. A client user sees only their own organisation.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">{clients.map(row)}</ul>
        )}
      </section>

      {editable && (
        <form action={createUser} className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Add a person</h2>
          </div>

          <div className="panel-body space-y-5">
            <Callout tone="info">
              Roles decide what someone may do and, through the impartiality rules, what they may
              not. A person with no role can sign in and act on nothing.
            </Callout>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Text name="name" label="Full name" required />
              <Text name="email" label="Email address" type="email" required />
            </div>

            <fieldset>
              <legend className="label">Roles</legend>
              <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {(Object.keys(ROLES) as (keyof typeof ROLES)[]).map((code) => (
                  <label key={code} className="flex items-center gap-2.5 text-sm">
                    <input type="checkbox" name="roles" value={code} className="accent-primary" />
                    {ROLES[code]}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label className="label" htmlFor="organizationId">
                Client organisation
              </label>
              <select id="organizationId" name="organizationId" className="input" defaultValue="">
                <option value="">— certification body staff —</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <p className="help">
                Required for the Client role, ignored for every other. It is the whole boundary of
                the portal: a client user sees this organisation and nothing else.
              </p>
            </div>
          </div>

          <div className="flex justify-end border-t border-outline-variant px-6 py-4">
            <button className="btn" type="submit">
              Add person
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
