import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { currentActor } from "@/lib/session";
import { canEditSettings } from "@iinone/core/settings-access";
import { ROLES, SCHEME_NAMES, parseRoles } from "@iinone/core/domain";
import { createUser } from "@/app/settings-actions";
import { Checks, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";
import { Empty, Tag } from "@/components/ui";
import { Plus } from "@/components/icons";

export const metadata = { title: "People" };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

export default async function PeoplePage() {
  const [{ users, organizations }, actor] = await Promise.all([api<Data<SettingsAdminService["people"]>>("/settings/people"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  const staff = users.filter((u) => !parseRoles(u.roles).includes("CLIENT"));
  const clients = users.filter((u) => parseRoles(u.roles).includes("CLIENT"));

  const row = (u: (typeof users)[number]) => {
    const roles = parseRoles(u.roles).filter((r) => r !== "CLIENT");
    return (
      <li key={u.id}>
        <Link
          href={`/settings/people/${u.id}`}
          className="flex items-center gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-cream-200 sm:gap-4 sm:px-6"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary-container text-xs font-semibold text-on-secondary-container">
            {initials(u.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{u.name}</p>
            <p className="help mt-0.5 truncate">{u.organization ? `${u.email} · ${u.organization.name}` : u.email}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">
              {roles.map((r) => (
                <Tag key={r} pen="muted">
                  {ROLES[r]}
                </Tag>
              ))}
            </div>
          </div>
          <div className="hidden flex-wrap justify-end gap-1.5 sm:flex">
            {roles.map((r) => (
              <Tag key={r} pen="muted">
                {ROLES[r]}
              </Tag>
            ))}
          </div>
          {!u.active && <Tag pen="amber">Invited</Tag>}
          {parseRoles(u.roles).length === 0 && <Tag pen="red">No role</Tag>}
        </Link>
      </li>
    );
  };

  return (
    <div className="space-y-5">
      {editable && (
        <details className="panel group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-6 [&::-webkit-details-marker]:hidden">
            <span className="panel-title">Add a person</span>
            <span className="btn btn-sm group-open:hidden">
              <Plus size={16} aria-hidden />
              Add
            </span>
            <span className="hidden text-sm text-muted group-open:inline">Close</span>
          </summary>
          <SettingsForm action={createUser}>
            <div className="space-y-5 border-t border-outline-variant px-5 py-5 sm:px-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Text name="name" label="Full name" required />
                <Text name="email" label="Email address" type="email" required />
              </div>
              <Checks name="roles" legend="Roles" options={Object.entries(ROLES)} help="A person with no role can sign in but do nothing." />
              <Checks name="competences" legend="Audit competence" options={Object.entries(SCHEME_NAMES)} />
              <div>
                <label className="label" htmlFor="organizationId">
                  Client organisation
                </label>
                <select id="organizationId" name="organizationId" className="input" defaultValue="">
                  <option value="">None (staff member)</option>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <p className="help">Only for the Client role. They see this organisation and nothing else.</p>
              </div>
            </div>
            <SaveBar label="Add and send invite" />
          </SettingsForm>
        </details>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Staff</h2>
          <span className="stamp">{staff.length}</span>
        </div>
        {staff.length === 0 ? <Empty>Nobody yet.</Empty> : <ul className="divide-y divide-outline-variant border-t border-outline-variant">{staff.map(row)}</ul>}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Client users</h2>
          <span className="stamp">{clients.length}</span>
        </div>
        {clients.length === 0 ? (
          <Empty>No client portal users yet.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">{clients.map(row)}</ul>
        )}
      </section>
    </div>
  );
}
