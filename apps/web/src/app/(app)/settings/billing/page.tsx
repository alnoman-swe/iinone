import { currentActor } from "@/lib/session";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveBilling } from "@/app/settings-actions";
import { STEPS } from "@iinone/core/dunning";
import { PAYMENT_TERMS_DAYS } from "@iinone/core/invoice";
import { Area, Group, SaveBar, Text } from "@/components/SettingsUI";
import { Tag } from "@/components/ui";

export const metadata = { title: "Billing settings" };

const TONE_PEN = { notice: "blue", chase: "amber", final: "red" } as const;
const TONE_LABEL = { notice: "Notice", chase: "Chase", final: "Final notice" } as const;

const when = (offset: number) =>
  offset < 0
    ? `${-offset} days before due`
    : offset === 0
      ? "on the due date"
      : `${offset} days overdue`;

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
    <form action={saveBilling} className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Billing</h2>
        <span className="stamp">
          {body.baseCurrency} · {body.paymentTermsDays} day terms
        </span>
      </div>

      <fieldset disabled={!editable} className="panel-body space-y-8">
        <Group title="Invoicing" hint="Applied when an invoice is raised. An issued invoice keeps the terms it was issued on.">
          <Text
            name="baseCurrency"
            label="Base currency"
            help="Three-letter ISO code. Invoices may be raised in another currency and carry the rate they were converted at."
            defaultValue={body.baseCurrency}
            placeholder="USD"
          />
          <Text
            name="invoicePrefix"
            label="Document number prefix"
            help="The stem of every invoice, credit note and certificate number — GRS gives GRS/INV/2026/0001 and GRS/QM/2026/0001. Changing it restarts the sequence; numbers already issued keep theirs."
            defaultValue={body.invoicePrefix}
          />
          <Text
            name="paymentTermsDays"
            label="Payment terms (days)"
            type="number"
            step="1"
            help={`Due date is the issue date plus this. The built-in default is ${PAYMENT_TERMS_DAYS}.`}
            defaultValue={body.paymentTermsDays}
            required
          />
          <div className="sm:col-span-2">
            <Area
              name="remitTo"
              label="Remittance details"
              help="Bank name, account and reference, printed on the invoice. Free text, because it differs by jurisdiction."
              defaultValue={body.remitTo}
              rows={4}
            />
          </div>
        </Group>

        <Group
          title="Payment reminders"
          hint="Days relative to the due date. Negative is before it. Each reminder is sent once per invoice; the order must ascend, or a final demand could precede its own first notice."
          cols={1}
        >
          <ul className="divide-y divide-outline-variant rounded-xl border border-outline-variant">
            {STEPS.map((step, i) => (
              <li key={step.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <Tag pen={TONE_PEN[step.tone]}>{TONE_LABEL[step.tone]}</Tag>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{step.subject}</p>
                  <p className="help mt-0.5">Currently sent {when(offsets[i])}.</p>
                </div>
                <input
                  aria-label={`Offset in days for ${step.key}`}
                  name={`offset_${i}`}
                  type="number"
                  step="1"
                  defaultValue={offsets[i]}
                  className="input input-dense num w-24"
                />
              </li>
            ))}
          </ul>
        </Group>
      </fieldset>

      {editable && (
        <SaveBar note="Reminders already sent are recorded per invoice and are never re-sent, whatever these offsets become." />
      )}
    </form>
  );
}
