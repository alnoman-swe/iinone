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
import { Breadcrumb, Callout, fmtDate, Tag } from "@/components/ui";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";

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

  return (
    <div className="space-y-6">
      <Breadcrumb
        items={[{ href: "/settings/schemes", label: "Duration tables" }, { label: base.name }]}
      />

      {malformed && (
        <Callout tone="danger" title="The stored override could not be read">
          The calculation has fallen back to the published baseline. Correct the table below or
          clear it.
        </Callout>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">{base.name}</h2>
          <Tag pen={resolved.verified ? "green" : "amber"}>
            {resolved.verified ? "Verified" : "Unverified"}
          </Tag>
        </div>

        <div className="panel-body space-y-5">
          <p className="text-sm text-on-surface-variant">
            {base.rule}. Beyond {base.bands[base.bands.length - 1].upTo} effective employees, one
            further day is added per {base.beyondCeiling.per}.
          </p>

          {editable ? (
            resolved.verified && cfg ? (
              <form action={revokeSignOff} className="flex flex-wrap items-center gap-3 rounded-xl border border-outline-variant px-4 py-3">
                <input type="hidden" name="scheme" value={scheme} />
                <p className="min-w-0 flex-1 text-sm">
                  Verified by <strong>{cfg.verifiedBy?.name ?? "—"}</strong> on{" "}
                  {fmtDate(cfg.verifiedAt)} against <strong>{cfg.controlledCopy}</strong>.
                </p>
                <ConfirmSubmit
                  message="Withdraw this verification? Durations for the scheme are unverified until someone signs off again."
                  className="btn-quiet"
                >
                  Withdraw sign-off
                </ConfirmSubmit>
              </form>
            ) : (
              <form action={signOffTable} className="flex flex-wrap items-end gap-3 rounded-xl border border-outline-variant px-4 py-4">
                <input type="hidden" name="scheme" value={scheme} />
                <div className="min-w-56 flex-1">
                  <Text
                    name="controlledCopy"
                    label="Controlled copy checked"
                    help="The issue and revision you held while checking, e.g. “IAF MD 5:2019 iss.4 rev.2”."
                    placeholder="IAF MD 5:2019 iss.4"
                    required
                  />
                </div>
                <button className="btn" type="submit">
                  Sign off as verified
                </button>
              </form>
            )
          ) : null}
        </div>

        <div className="overflow-x-auto border-t border-outline-variant">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-outline-variant text-left">
                <th scope="col" className="px-6 py-2.5 font-medium text-muted">Up to employees</th>
                <th scope="col" className="px-6 py-2.5 font-medium text-muted">Published baseline</th>
                <th scope="col" className="px-6 py-2.5 font-medium text-muted">In use</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {rows.map((r) => (
                <tr key={r.upTo} className={r.changed ? "bg-wash-amber" : undefined}>
                  <td className="num px-6 py-2">{r.upTo}</td>
                  <td className="num px-6 py-2 text-muted">{r.baseline ?? "—"}</td>
                  <td className="num px-6 py-2 font-medium">
                    {r.inUse ?? "band removed"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <form action={saveSchemeBands} className="panel">
          <input type="hidden" name="scheme" value={scheme} />
          <div className="panel-head">
            <h2 className="panel-title">Deviate from the published table</h2>
          </div>

          <div className="panel-body space-y-5">
            <Callout tone="warn" title="Changing these numbers withdraws the sign-off">
              What was checked against the controlled copy would no longer be what the calculation
              uses, so verification has to be given again.
            </Callout>

            <Area
              name="bandOverrides"
              label="Band table"
              help='A JSON array, ascending by "upTo", e.g. [{"upTo":25,"days":3},{"upTo":45,"days":4}]. Leave empty to use the published baseline.'
              defaultValue={cfg?.bandOverrides}
              rows={10}
            />
            <Area
              name="notes"
              label="Justification"
              help="Why this certification body departs from the published table. Read by the accreditation assessor."
              defaultValue={cfg?.notes}
            />
          </div>

          <div className="flex justify-end border-t border-outline-variant px-6 py-4">
            <button className="btn" type="submit">
              Save table
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
