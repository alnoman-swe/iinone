import { feeBookOf } from "@iinone/core/issuer";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { currentActor } from "@/lib/session";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveFees } from "@/app/settings-actions";
import { computeFees } from "@iinone/core/manday/fees";
import { Group, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";
import { fmtMoney } from "@/components/ui";

export const metadata = { title: "Fees" };

export default async function FeesPage() {
  const [{ body, derivation, sample }, actor] = await Promise.all([api<Data<SettingsAdminService["fees"]>>("/settings/fees"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  // A rate is an abstraction until you see the three-year schedule it produces,
  // so the same numbers are priced against a worked example on the same screen.
  const fees = computeFees(derivation, feeBookOf(body));
  const employees = sample.sites[0].employees;

  return (
    <div className="space-y-6">
      <SettingsForm action={saveFees} className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Fee book</h2>
          <span className="stamp">{fmtMoney(body.dayRate, body.baseCurrency)} / audit day</span>
        </div>

        <fieldset disabled={!editable} className="panel-body space-y-8">
          <Group title="Audit time" hint={`Per audit day, in ${body.baseCurrency}.`}>
            <Text name="dayRate" label="Audit day rate" type="number" min="0" step="0.01" defaultValue={body.dayRate} required />
            <Text name="travelDayRate" label="Travel day rate" type="number" min="0" step="0.01" defaultValue={body.travelDayRate} />
            <Text
              name="travelDaysPerVisit"
              label="Travel days per visit"
              type="number"
              min="0"
              step="0.5"
              defaultValue={body.travelDaysPerVisit}
            />
            <Text
              name="expensesPerVisit"
              label="Expenses per visit"
              type="number"
              min="0"
              step="0.01"
              help="Travel, hotel and meals, as one figure."
              defaultValue={body.expensesPerVisit}
            />
          </Group>

          <Group title="Fixed charges">
            <Text name="applicationFee" label="Application fee" type="number" min="0" step="0.01" defaultValue={body.applicationFee} />
            <Text name="certificateFee" label="Certificate issue fee" type="number" min="0" step="0.01" defaultValue={body.certificateFee} />
            <Text
              name="annualFee"
              label="Annual maintenance fee"
              type="number"
              min="0"
              step="0.01"
              help="Charged once per year of the cycle."
              defaultValue={body.annualFee}
            />
            <Text
              name="annualIncreasePercent"
              label="Annual indexation (%)"
              type="number"
              step="0.1"
              help="Added to each following year."
              defaultValue={body.annualIncreasePercent}
            />
          </Group>
        </fieldset>

        {editable && <SaveBar note="New proposals use these rates. Approved ones keep their own." />}
      </SettingsForm>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Worked example</h2>
          <span className="stamp">{fmtMoney(fees.total, fees.currency)} over three years</span>
        </div>

        <div className="px-5 pb-2 sm:px-6">
          <p className="text-sm text-on-surface-variant">
            One ISO 9001 site with {employees} employees ({derivation.initial} audit days), priced
            with the saved rates.{" "}
            {derivation.warnings.length > 0 && (
              <span className="text-pen-amber">
                This table is not yet verified, so the figure carries a warning.
              </span>
            )}
          </p>
        </div>

        <ul className="divide-y divide-outline-variant">
          {fees.years.map((y, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3.5 sm:px-6">
              <span className="stamp shrink-0">Year {y.year}</span>
              <span className="min-w-0 flex-1 text-sm">{y.label}</span>
              <span className="text-xs text-muted">{y.mandays} days</span>
              <span className="num text-sm font-medium">{fmtMoney(y.total, fees.currency)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
