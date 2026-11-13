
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
import { Checks, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm, Submit } from "@/components/SettingsForm";
import { ZoneSelect } from "@/components/ZoneSelect";
import { Breadcrumb, Callout, Empty, fmtDate, Tag, fmtDateIn } from "@/components/ui";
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
    <div className="space-y-5">
      <Breadcrumb items={[{ href: "/settings/people", label: "People" }, { label: user.name }]} />

      {!user.active && (
        <Callout tone="warn" title="Invite not accepted yet">
          <p>
            {user.name} can sign in once they open their invite link.
            {pendingLink ? " Email isn't set up, so share this link with them directly:" : ""}
          </p>
          {pendingLink && (
            <div className="mt-3">
              <CopyLink url={pendingLink} />
            </div>
          )}
          {editable && (
            <SettingsForm action={resendInvite} success="Invite sent" className="mt-3">
              <input type="hidden" name="id" value={user.id} />
              <Submit className="btn btn-sm btn-quiet">Resend invite</Submit>
            </SettingsForm>
          )}
        </Callout>
      )}

      <SettingsForm action={updateUser} className="panel">
        <input type="hidden" name="id" value={user.id} />
        <div className="panel-head">
          <h2 className="panel-title">Profile</h2>
        </div>

        <fieldset disabled={!editable} className="panel-body space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Text name="name" label="Full name" defaultValue={user.name} required />
            <Text name="email" label="Email address" type="email" defaultValue={user.email} required />
            <ZoneSelect
              value={user.timeZone}
              label="Timezone"
              inherit="Same as the certification body"
              help="For staff working outside the main office."
            />
          </div>

          <Checks name="roles" legend="Roles" options={Object.entries(ROLES)} checked={roles} />
          <Checks
            name="competences"
            legend="Audit competence"
            options={Object.entries(SCHEME_NAMES)}
            checked={user.competences.split(",")}
            help="Standards this person may audit (ISO 17021-1 §7.1)."
          />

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
              <option value="">None (staff member)</option>
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <p className="help">Only used with the Client role.</p>
          </div>
        </fieldset>

        {editable && <SaveBar />}
      </SettingsForm>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Conflicts of interest</h2>
        </div>
        <p className="max-w-prose px-5 pb-4 text-sm text-on-surface-variant sm:px-6">
          A declared relationship keeps this person off that client until the cooling-off date
          (ISO 17021-1 §5.2.2).
        </p>

        {user.declarations.length === 0 ? (
          <Empty>Nothing declared.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant border-t border-outline-variant">
            {user.declarations.map((d) => {
              const active = declarationBlocks([d], d.organizationId);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{d.organization.name}</p>
                    <p className="help mt-0.5">
                      {REASONS[d.reason as keyof typeof REASONS] ?? d.reason}
                      {d.detail && ` — ${d.detail}`} · declared {fmtDateIn(d.declaredAt, actor.zone)}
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
                    <SettingsForm action={removeDeclaration} success="Declaration removed">
                      <input type="hidden" name="id" value={d.id} />
                      <ConfirmSubmit
                        message="Remove this declaration? The person can then be assigned to this client."
                        className="btn-text btn-sm"
                      >
                        Remove
                      </ConfirmSubmit>
                    </SettingsForm>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {editable && (
          <SettingsForm action={addDeclaration} success="Declaration added" className="space-y-4 border-t border-outline-variant px-5 py-5 sm:px-6">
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
              <Text name="expiresAt" label="Cooling-off ends" type="date" help="Blank means it never ends." />
            </div>
            <Text name="detail" label="Detail" placeholder="What the relationship was" />
            <div className="flex justify-end">
              <Submit className="btn w-full sm:w-auto">Add declaration</Submit>
            </div>
          </SettingsForm>
        )}
      </section>

      {editable && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Delete person</h2>
          </div>
          <div className="panel-body">
            {blocked ? (
              <Callout tone="info" title="Can't be deleted">
                {blocked}
              </Callout>
            ) : (
              <SettingsForm action={deleteUser} className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <input type="hidden" name="id" value={user.id} />
                <p className="min-w-0 flex-1 text-sm text-on-surface-variant">
                  {user.name} has no audit history, so they can be deleted.
                </p>
                <ConfirmSubmit message={`Delete ${user.name}? This cannot be undone.`} className="btn-danger self-start sm:self-auto">
                  Delete person
                </ConfirmSubmit>
              </SettingsForm>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
