import { currentActor } from "@/lib/session";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveBilling } from "@/app/settings-actions";
import { STEPS } from "@iinone/core/dunning";
import { PAYMENT_TERMS_DAYS } from "@iinone/core/invoice";
import { Area, Group, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";
import { Tag, Req } from "@/components/ui";

export const metadata = { title: "Billing settings" };

const TONE_PEN = { notice: "blue", chase: "amber", final: "red" } as const;
const TONE_LABEL = { notice: "Notice", chase: "Chase", final: "Final notice" } as const;

const when = (offset: number) =>
  offset < 0
    ? `${-offset} days before due`
    : offset === 0
      ? "on the due date"
      : `${offset} days overdue`;

/** Subjects are templates; show them as a client would read them. */
const sample = (subject: string) => subject.replace("{number}", "INV-1042").replace("{dueDate}", "15 March").replace(/\{\w+\}/g, "…");

export default async function BillingPage() {
  const [body, actor] = await Promise.all([api<Data<SettingsAdminService["body"]>>("/settings/body"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  // Blank means the code defaults are in force; that is what the reader needs
  // to see, so fall back to STEPS rather than showing empty boxes.
  let offsets = STEPS.map((s) => s.offsetDays);
  try {
    const parsed = JSON.parse(body.dunningOffsets || "[]");
    if (Array.isArray(parsed) && parsed.length === STEPS.length) offsets = parsed;
  } catch {
    /* keep the defaults */
  }

  return (
    <SettingsForm action={saveBilling} className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Billing</h2>
      </div>

      <fieldset disabled={!editable} className="panel-body space-y-8">
        <Group title="Invoicing" hint="Issued invoices keep the terms they were issued on.">
          <div>
            <label className="label" htmlFor="baseCurrency">
              Base currency
              <Req />
            </label>
            <input
              id="baseCurrency"
              name="baseCurrency"
              defaultValue={body.baseCurrency}
              placeholder="USD"
              required
              maxLength={3}
              pattern="[A-Za-z]{3}"
              title="A three-letter currency code, e.g. USD"
              className="input uppercase"
            />
            <p className="help">Three-letter code, e.g. USD, EUR, BDT.</p>
          </div>
          <Text
            name="invoicePrefix"
            label="Document number prefix"
            help="Starts every invoice and certificate number. Changing it restarts numbering."
            defaultValue={body.invoicePrefix}
          />
          <Text
            name="paymentTermsDays"
            label="Payment terms (days)"
            type="number"
            step="1"
            min="0"
            help={`Days from issue to due date. Default ${PAYMENT_TERMS_DAYS}.`}
            defaultValue={body.paymentTermsDays}
            required
          />
          <div className="sm:col-span-2">
            <Area
              name="remitTo"
              label="Remittance details"
              help="Bank details printed on every invoice."
              defaultValue={body.remitTo}
              rows={4}
            />
          </div>
        </Group>

        <Group
          title="Payment reminders"
          hint="Days from the due date. Use a negative number to send before it."
          cols={1}
        >
          <ul className="divide-y divide-outline-variant rounded-xl border border-outline-variant">
            {STEPS.map((step, i) => (
              <li key={step.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0">
                  <Tag pen={TONE_PEN[step.tone]}>{TONE_LABEL[step.tone]}</Tag>
                  <p className="mt-1.5 text-sm leading-snug">{sample(step.subject)}</p>
                  <p className="help mt-0.5">Sent {when(offsets[i])}</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted">
                  <input
                    aria-label={`Days from due date for ${TONE_LABEL[step.tone].toLowerCase()}: ${step.subject}`}
                    name={`offset_${i}`}
                    type="number"
                    step="1"
                    defaultValue={offsets[i]}
                    className="input input-dense num w-20 text-right"
                  />
                  days
                </label>
              </li>
            ))}
          </ul>
        </Group>
      </fieldset>

      {editable && (
        <SaveBar note="A reminder is never sent twice for the same invoice." />
      )}
    </SettingsForm>
  );
}
