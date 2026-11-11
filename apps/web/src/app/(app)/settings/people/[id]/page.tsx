
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { currentActor } from "@/lib/session";
import { canEditSettings, declarationBlocks, deleteBlockedBy } from "@iinone/core/settings-access";
import { ROLES, SCHEME_NAMES, parseRoles } from "@iinone/core/domain";
import {
  addDeclaration,
  deleteUser,
  removeDeclaration,
  resendInvite,
  updateUser,
} from "@/app/settings-actions";
import { CopyLink } from "@/components/CopyLink";
import { Area, Text } from "@/components/SettingsUI";
import { ZoneSelect } from "@/components/ZoneSelect";
import { Breadcrumb, Callout, Empty, fmtDate, Tag } from "@/components/ui";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";

export const metadata = { title: "Person" };

const REASONS = {
  CONSULTANCY: "Provided consultancy to this client",
  EMPLOYMENT: "Employed by this client",
  FAMILY: "Family or personal relationship",
  FINANCIAL: "Financial interest",
  OTHER: "Other declared relationship",
} as const;

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [{ user, organizations, pendingLink }, actor] = await Promise.all([
    api<Data<SettingsAdminService["person"]>>(`/settings/people/${id}`),
    currentActor(),
  ]);

  const editable = canEditSettings(actor.roles);
  const roles = parseRoles(user.roles);
  const blocked = deleteBlockedBy(user._count);

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ href: "/settings/people", label: "People" }, { label: user.name }]} />

      {!user.active && (
        <Callout tone="warn" title="Invite not yet accepted">
          <p>
            {user.name} has no password yet and cannot sign in until they open their invite link.
            {pendingLink
              ? " No email transport is configured, so the link was recorded in the outbox rather than sent — pass it on directly:"
              : ""}
          </p>
          {pendingLink && (
            <div className="mt-3">
              <CopyLink url={pendingLink} />
            </div>
          )}
          {editable && (
            <form action={resendInvite} className="mt-3">
              <input type="hidden" name="id" value={user.id} />
              <button className="btn btn-sm btn-quiet" type="submit">
                Send a fresh invite
              </button>
            </form>
          )}
        </Callout>
      )}

      <form action={updateUser} className="panel">
        <input type="hidden" name="id" value={user.id} />
        <div className="panel-head">
          <h2 className="panel-title">{user.name}</h2>
          <span className="stamp">{user.email}</span>
        </div>

        <fieldset disabled={!editable} className="panel-body space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Text name="name" label="Full name" defaultValue={user.name} required />
            <Text name="email" label="Email address" type="email" defaultValue={user.email} required />
            <ZoneSelect
              value={user.timeZone}
              label="Timezone"
              inherit="Same as the certification body"
              help="What this person's diary reads in. Set it for anyone who does not sit in the head office."
            />
          </div>

          <fieldset>
            <legend className="label">Roles</legend>
            <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {(Object.keys(ROLES) as (keyof typeof ROLES)[]).map((code) => (
                <label key={code} className="flex items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    name="roles"
                    value={code}
                    defaultChecked={roles.includes(code)}
                    className="accent-primary"
                  />
                  {ROLES[code]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label">Audit competence</legend>
            <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {Object.entries(SCHEME_NAMES).map(([code, label]) => (
                <label key={code} className="flex items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    name="competences"
                    value={code}
                    defaultChecked={user.competences.split(",").includes(code)}
                    className="accent-primary"
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="help">Standards this person may audit as auditor or team leader (ISO 17021-1 §7.1).</p>
          </fieldset>

          <div>
            <label className="label" htmlFor="organizationId">
              Client organisation
            </label>
            <select
              id="organizationId"
              name="organizationId"
              className="input"
              defaultValue={user.organizationId ?? ""}
            >
              <option value="">— certification body staff —</option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <p className="help">Applied only when the Client role is held.</p>
          </div>
        </fieldset>

        {editable && (
          <div className="flex justify-end border-t border-outline-variant px-6 py-4">
            <button className="btn" type="submit">
              Save changes
            </button>
          </div>
        )}
      </form>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Impartiality declarations</h2>
          <span className="stamp">ISO 17021-1 §5.2.2</span>
        </div>

        <div className="px-6 pb-1 pt-4">
          <p className="max-w-prose text-sm text-on-surface-variant">
            A declared prior relationship with a client bars this person from that client until the
            cooling-off period lapses — two years after consultancy, under §5.2.2. Declared at the
            person, so it holds across every cycle rather than being re-entered each time.
          </p>
        </div>

        {user.declarations.length === 0 ? (
          <Empty>Nothing declared. This person has no recorded relationship with any client.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {user.declarations.map((d) => {
              const active = declarationBlocks([d], d.organizationId);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{d.organization.name}</p>
                    <p className="help mt-0.5">
                      {REASONS[d.reason as keyof typeof REASONS] ?? d.reason}
                      {d.detail && ` — ${d.detail}`} · declared {fmtDate(d.declaredAt)}
                    </p>
                  </div>
                  <Tag pen={active ? "red" : "muted"}>
                    {active
                      ? d.expiresAt
                        ? `Barred until ${fmtDate(d.expiresAt)}`
                        : "Barred indefinitely"
                      : `Lapsed ${fmtDate(d.expiresAt)}`}
                  </Tag>
                  {editable && (
                    <form action={removeDeclaration}>
                      <input type="hidden" name="id" value={d.id} />
                      <ConfirmSubmit
                        message="Remove this declaration? The person is no longer barred from this client."
                        className="btn-text"
                      >
                        Remove
                      </ConfirmSubmit>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {editable && (
          <form action={addDeclaration} className="space-y-4 border-t border-outline-variant px-6 py-5">
            <input type="hidden" name="userId" value={user.id} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="declOrg">
                  Client
                </label>
                <select id="declOrg" name="organizationId" className="input" defaultValue="" required>
                  <option value="" disabled>
                    Choose a client
                  </option>
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="declReason">
                  Relationship
                </label>
                <select id="declReason" name="reason" className="input" defaultValue="CONSULTANCY">
                  {Object.entries(REASONS).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <Text
                name="expiresAt"
                label="Cooling-off ends"
                type="date"
                help="Leave blank if it never lapses."
              />
            </div>
            <Area name="detail" label="Detail" rows={2} help="What the relationship was, in one line." />
            <div className="flex justify-end">
              <button className="btn" type="submit">
                Declare
              </button>
            </div>
          </form>
        )}
      </section>

      {editable && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Remove this person</h2>
          </div>
          <div className="panel-body">
            {blocked ? (
              <Callout tone="info" title="Cannot be deleted">
                {blocked}
              </Callout>
            ) : (
              <form action={deleteUser} className="flex flex-wrap items-center gap-4">
                <input type="hidden" name="id" value={user.id} />
                <p className="min-w-0 flex-1 text-sm text-on-surface-variant">
                  This person appears nowhere in the audit trail, so the record can be removed.
                </p>
                <ConfirmSubmit message={`Delete ${user.name}? This cannot be undone.`} className="btn-danger">
                  Delete person
                </ConfirmSubmit>
              </form>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
