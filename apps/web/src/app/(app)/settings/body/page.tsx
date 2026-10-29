import { currentActor } from "@/lib/session";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveIdentity } from "@/app/settings-actions";
import { Area, Group, SaveBar, Text } from "@/components/SettingsUI";
import { ZoneSelect } from "@/components/ZoneSelect";
import { zoneLabel } from "@iinone/core/timezone";
import { Callout } from "@/components/ui";

export const metadata = { title: "Certification body" };

export default async function BodyPage() {
  const [body, actor] = await Promise.all([api<Data<SettingsAdminService["body"]>>("/settings/body"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  return (
    <form action={saveIdentity} className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Certification body</h2>
        <span className="stamp">{body.legalName || "Not yet named"}</span>
      </div>

      <fieldset disabled={!editable} className="panel-body space-y-8">
        {!body.legalName && (
          <Callout tone="warn" title="No legal name recorded">
            Certificates, proposals and invoices are all issued in this name. Until it is set they
            go out under a placeholder.
          </Callout>
        )}

        {body.legalName && !body.accreditationBody && (
          <Callout tone="warn" title="No accreditation recorded">
            Documents print &ldquo;Certification body · ISO/IEC 17021-1&rdquo; with no mark. ISO
            17021-1 §8.3 requires the accreditation to be identifiable on the certificate.
          </Callout>
        )}

        <Group
          title="Identity"
          hint="Printed at the head of every proposal, invoice, certificate and email. The trading name is what appears; the legal name signs the invoice."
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
          title="Where you operate"
          hint="The body's own clock. Office hours on a booking page, every appointment in the diary and the times printed in a client's confirmation are all read in it, so this is the one setting an office outside UTC has to get right."
        >
          <ZoneSelect
            value={body.timeZone}
            help={`Currently ${zoneLabel(body.timeZone)}. Staff who sit elsewhere can override it on their own record.`}
          />
        </Group>

        <Group title="Registration" hint="Shown on invoices where the jurisdiction requires it.">
          <Text name="companyRegNo" label="Company registration number" defaultValue={body.companyRegNo} />
          <Text name="taxRegNo" label="Tax / VAT registration number" defaultValue={body.taxRegNo} />
        </Group>

        <Group
          title="Accreditation"
          hint="ISO 17021-1 §8.3 — the accreditation mark must be identifiable on the certificate. Left blank, documents fall back to an unaccredited line."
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

      {editable && <SaveBar note="Changes apply to documents issued from now on. Anything already issued keeps the details it was issued with." />}
    </form>
  );
}
