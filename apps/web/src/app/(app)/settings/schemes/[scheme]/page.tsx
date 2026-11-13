import { notFound } from "next/navigation";

import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { currentActor } from "@/lib/session";
import { canSignOffTables } from "@iinone/core/settings-access";
import { TABLES } from "@iinone/core/manday/tables";
import { bandDiff, parseBands, resolveTable } from "@iinone/core/manday/resolve";
import type { SchemeId } from "@iinone/core/manday/types";
import { revokeSignOff, saveSchemeBands, signOffTable } from "@/app/settings-actions";
import { Area, Text } from "@/components/SettingsUI";
import { Breadcrumb, Callout, Tag, fmtDateIn } from "@/components/ui";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SaveBar, SettingsForm, Submit } from "@/components/SettingsForm";

export const metadata = { title: "Scheme" };

export default async function SchemeTablePage({
  params,
}: {
  params: Promise<{ scheme: string }>;
}) {
  const { scheme } = await params;
  if (!(scheme in TABLES)) notFound();

  const base = TABLES[scheme as SchemeId];
  const [cfg, actor] = await Promise.all([api<Data<SettingsAdminService["scheme"]>>(`/settings/schemes/${scheme}`), currentActor()]);

  const resolved = resolveTable(base, cfg ?? undefined);
  const rows = bandDiff(base, resolved);
  const editable = canSignOffTables(actor.roles);
  const malformed = Boolean(cfg?.bandOverrides) && parseBands(cfg!.bandOverrides) === null;
  const changed = rows.filter((r) => r.changed).length;

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ href: "/settings/schemes", label: "Duration tables" }, { label: base.name }]} />

      {malformed && (
        <Callout tone="danger" title="The saved table could not be read">
          The published baseline is in use until it is saved again.
        </Callout>
      )}

      <section className="panel">
        <div className="panel-head flex-wrap">
          <h2 className="panel-title">{base.name}</h2>
          <Tag pen={resolved.verified ? "green" : "amber"}>{resolved.verified ? "Verified" : "Unverified"}</Tag>
        </div>

        <div className="panel-body space-y-4">
          <p className="text-sm text-on-surface-variant">
            {base.rule}. Above {base.bands[base.bands.length - 1].upTo} employees, add one day per{" "}
            {base.beyondCeiling.per}.
          </p>

          {resolved.verified && cfg ? (
            <SettingsForm
              action={revokeSignOff}
              success="Sign-off withdrawn"
              className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 sm:flex-row sm:items-center"
            >
              <input type="hidden" name="scheme" value={scheme} />
              <p className="min-w-0 flex-1 text-sm">
                Verified by <strong>{cfg.verifiedBy?.name ?? "—"}</strong> on {fmtDateIn(cfg.verifiedAt, actor.zone)} against{" "}
                <strong>{cfg.controlledCopy}</strong>.
              </p>
              {editable && (
                <ConfirmSubmit
                  message="Withdraw this sign-off? The table stays unverified until someone signs it off again."
                  className="btn-quiet btn-sm self-start sm:self-auto"
                >
                  Withdraw sign-off
                </ConfirmSubmit>
              )}
            </SettingsForm>
          ) : (
            editable && (
              <SettingsForm
                action={signOffTable}
                success="Table signed off"
                className="flex flex-col gap-3 rounded-xl border border-outline-variant px-4 py-4 sm:flex-row sm:items-end"
              >
                <input type="hidden" name="scheme" value={scheme} />
                <div className="min-w-0 flex-1">
                  <Text
                    name="controlledCopy"
                    label="Checked against"
                    placeholder="IAF MD 5:2019 iss.4 rev.2"
                    required
                  />
                </div>
                <Submit>Sign off as verified</Submit>
              </SettingsForm>
            )
          )}
        </div>
      </section>

      <SettingsForm action={saveSchemeBands} success="Table saved" className="panel">
        <input type="hidden" name="scheme" value={scheme} />
        <input type="hidden" name="current" value={cfg?.bandOverrides ?? ""} />
        <div className="panel-head flex-wrap">
          <h2 className="panel-title">Audit days by employee count</h2>
          {changed > 0 && <Tag pen="amber">{changed} changed from published</Tag>}
        </div>

        <fieldset disabled={!editable} className="min-w-0">
          <div className="overflow-x-auto border-t border-outline-variant">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-outline-variant text-left">
                  <th scope="col" className="px-5 py-2.5 font-medium text-muted sm:px-6">Up to employees</th>
                  <th scope="col" className="px-5 py-2.5 font-medium text-muted sm:px-6">Published</th>
                  <th scope="col" className="px-5 py-2.5 text-right font-medium text-muted sm:px-6">Audit days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {rows.map((r) => (
                  <tr key={r.upTo} className={r.changed ? "bg-wash-amber" : undefined}>
                    <td className="num px-5 py-1.5 sm:px-6">{r.upTo.toLocaleString()}</td>
                    <td className="num px-5 py-1.5 text-muted sm:px-6">{r.baseline ?? "—"}</td>
                    <td className="px-5 py-1.5 text-right sm:px-6">
                      <input
                        name={`band:${r.upTo}`}
                        type="number"
                        min="0"
                        step="any"
                        defaultValue={r.inUse ?? ""}
                        placeholder="—"
                        aria-label={`Audit days for up to ${r.upTo} employees`}
                        className="input input-dense num w-20 text-right sm:w-24"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 border-t border-outline-variant px-5 py-5 sm:px-6">
            <Area
              name="notes"
              label="Reason for changes"
              help="Read by your accreditation assessor. Leave blank if you use the published table."
              defaultValue={cfg?.notes}
              rows={2}
            />
          </div>
        </fieldset>

        {editable && <SaveBar label="Save table" note="Changing any audit days withdraws the sign-off." />}
      </SettingsForm>
    </div>
  );
}
