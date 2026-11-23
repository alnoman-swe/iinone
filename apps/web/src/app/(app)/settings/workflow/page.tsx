import { currentActor } from "@/lib/session";
import { api, type Data } from "@/lib/api";
import type { SettingsAdminService } from "api/settings/admin.service";
import { canEditSettings } from "@iinone/core/settings-access";
import { saveWorkflow } from "@/app/settings-actions";
import { Group, Text } from "@/components/SettingsUI";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";

export const metadata = { title: "Workflow settings" };

export default async function WorkflowPage() {
  const [body, actor] = await Promise.all([api<Data<SettingsAdminService["body"]>>("/settings/body"), currentActor()]);
  const editable = canEditSettings(actor.roles);

  return (
    <SettingsForm action={saveWorkflow} className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Workflow</h2>
      </div>

      <fieldset disabled={!editable} className="panel-body space-y-8">
        <Group
          title="Non-conformity deadlines"
          hint="Days the client has to respond, counted from the day a finding is raised. Set them to match your procedure."
          cols={2}
        >
          <Text name="majorNcDays" label="Major non-conformity" type="number" min="1" step="1" defaultValue={body.majorNcDays} required />
          <Text name="minorNcDays" label="Minor non-conformity" type="number" min="1" step="1" defaultValue={body.minorNcDays} required />
        </Group>

        <Group title="Proposals" hint="How long a quotation stays open for the client to accept.">
          <Text
            name="proposalValidDays"
            label="Proposal validity (days)"
            type="number"
            min="1"
            step="1"
            defaultValue={body.proposalValidDays}
            required
          />
        </Group>

        <Group
          title="Competence monitoring"
          hint="How often each auditor is witnessed on site and each assessed person is evaluated (ISO 17021-1 §7.2.10). Drives the flags on the competence register."
          cols={2}
        >
          <Text name="witnessIntervalMonths" label="Witness assessment every (months)" type="number" min="1" step="1" defaultValue={body.witnessIntervalMonths} required />
          <Text name="evaluationIntervalMonths" label="Performance evaluation every (months)" type="number" min="1" step="1" defaultValue={body.evaluationIntervalMonths} required />
        </Group>

        <Group
          title="Handoff emails"
          hint="When a file reaches a new stage, the people whose role acts next are emailed. Anyone kept out by impartiality is not asked."
          cols={1}
        >
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" name="notifyStaff" defaultChecked={body.notifyStaff} className="accent-primary" />
            Email colleagues when a file is waiting on them
          </label>
        </Group>
      </fieldset>

      {editable && <SaveBar note="Applies to findings raised and proposals drafted from now on." />}
    </SettingsForm>
  );
}
