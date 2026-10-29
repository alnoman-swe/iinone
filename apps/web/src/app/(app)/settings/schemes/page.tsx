import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { currentActor } from "@/lib/session";
import { canSignOffTables } from "@iinone/core/settings-access";
import { TABLES } from "@iinone/core/manday/tables";
import { bandDiff, parseBands, resolveTable } from "@iinone/core/manday/resolve";
import type { SchemeId } from "@iinone/core/manday/types";
import { Callout, fmtDate, Tag } from "@/components/ui";

export const metadata = { title: "Schemes" };

export default async function SchemesPage() {
  const [configs, actor] = await Promise.all([api<Data<SettingsAdminService["schemes"]>>("/settings/schemes"), currentActor()]);
  const byScheme = new Map(configs.map((c) => [c.scheme, c]));
  const ids = Object.keys(TABLES) as SchemeId[];
  const unverified = ids.filter((id) => !byScheme.get(id)?.verifiedAt).length;

  return (
    <div className="space-y-6">
      {unverified > 0 && (
        <Callout tone="warn" title={`${unverified} of ${ids.length} tables are unverified`}>
          Every derivation using an unverified table carries a warning through to the proposal.
          Check the table against your controlled copy of the standard, then sign it off.
          {!canSignOffTables(actor.roles) && " Sign-off is held by scheme managers and administrators."}
        </Callout>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Audit duration tables</h2>
          <span className="stamp">{ids.length - unverified} verified</span>
        </div>

        <ul className="divide-y divide-outline-variant">
          {ids.map((id) => {
            const base = TABLES[id];
            const cfg = byScheme.get(id);
            const resolved = resolveTable(base, cfg);
            const overridden = bandDiff(base, resolved).filter((r) => r.changed).length;
            const malformed = Boolean(cfg?.bandOverrides) && parseBands(cfg!.bandOverrides) === null;

            return (
              <li key={id}>
                <Link
                  href={`/settings/schemes/${id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 transition-colors duration-150 hover:bg-cream-200"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="text-sm font-medium">{base.name}</span>
                      <span className="text-xs text-muted">{base.rule}</span>
                    </div>
                    <p className="help mt-0.5">
                      {resolved.verified && cfg?.verifiedAt
                        ? `Verified by ${cfg.verifiedBy?.name ?? "—"} on ${fmtDate(cfg.verifiedAt)} against ${cfg.controlledCopy}.`
                        : "Not verified against a controlled copy."}
                    </p>
                  </div>

                  {malformed && <Tag pen="red">Override unreadable — baseline in use</Tag>}
                  {overridden > 0 && !malformed && (
                    <Tag pen="amber">
                      {overridden} band{overridden === 1 ? "" : "s"} deviate
                    </Tag>
                  )}
                  <Tag pen={resolved.verified ? "green" : "amber"}>
                    {resolved.verified ? "Verified" : "Unverified"}
                  </Tag>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
