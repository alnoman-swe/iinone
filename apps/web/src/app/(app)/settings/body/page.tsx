import { currentActor } from "@/lib/session";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveIdentity } from "@/app/settings-actions";
import { Area, Group, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";
import { ZoneSelect } from "@/components/ZoneSelect";
import { Callout } from "@/components/ui";

export const metadata = { title: "Certification body" };

export default async function BodyPage() {
  const [body, actor] = await Promise.all([api<Data<SettingsAdminService["body"]>>("/settings/body"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  return (
    <SettingsForm action={saveIdentity} className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Certification body</h2>
      </div>

      <fieldset disabled={!editable} className="panel-body space-y-8">
        {!body.legalName && (
          <Callout tone="warn" title="Add your legal name">
            Certificates, proposals and invoices are issued in this name.
          </Callout>
        )}

        {body.legalName && !body.accreditationBody && (
          <Callout tone="warn" title="Add your accreditation">
            ISO/IEC 17021-1 §8.3 requires it to be identifiable on every certificate.
          </Callout>
        )}

        <Group
          title="Identity"
          hint="Printed on every proposal, invoice, certificate and email."
        >
          <Text name="legalName" label="Registered legal name" defaultValue={body.legalName} required />
          <Text
            name="tradingName"
            label="Trading name"
            help="Left blank, the legal name is used."
            defaultValue={body.tradingName}
          />
          <div className="sm:col-span-2">
            <Area name="address" label="Registered address" defaultValue={body.address} rows={3} />
          </div>
          <Text name="country" label="Country" defaultValue={body.country} />
          <Text name="website" label="Website" type="url" defaultValue={body.website} placeholder="https://" />
          <Text name="email" label="General email" type="email" defaultValue={body.email} />
          <Text name="phone" label="Telephone" defaultValue={body.phone} />
        </Group>

        <Group
          title="Timezone"
          hint="Used for booking pages, the diary and appointment emails."
        >
          <ZoneSelect
            value={body.timeZone}
            label="Office timezone"
            help="Staff elsewhere can set their own on their profile."
          />
        </Group>

        <Group title="Registration" hint="Shown on invoices where the jurisdiction requires it.">
          <Text name="companyRegNo" label="Company registration number" defaultValue={body.companyRegNo} />
          <Text name="taxRegNo" label="Tax / VAT registration number" defaultValue={body.taxRegNo} />
        </Group>

        <Group
          title="Accreditation"
          hint="Shown on certificates."
        >
          <Text
            name="accreditationBody"
            label="Accreditation body"
            defaultValue={body.accreditationBody}
            placeholder="e.g. UKAS, ANAB, JAS-ANZ"
          />
          <Text name="accreditationNo" label="Accreditation number" defaultValue={body.accreditationNo} />
        </Group>
      </fieldset>

      {editable && <SaveBar note="Applies to documents issued from now on." />}
    </SettingsForm>
  );
}
