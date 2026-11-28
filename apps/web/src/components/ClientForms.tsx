"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Buildings, Plus, Trash, X } from "@/components/icons";

import {
  addClientSite,
  createClient,
  openCycleForClient,
  removeClientSite,
  updateClient,
} from "@/app/client-actions";
import { SCHEME_NAMES } from "@iinone/core/domain";
import { IAF_CODES, parseIafCodes } from "@iinone/core/competence";
import type { ActionResult } from "@/lib/action-result";
import { useToast } from "@/components/Toast";
import { Callout, CurrencySelect, Spinner, Req, Hint } from "@/components/ui";
import { SettingsForm, Submit } from "@/components/SettingsForm";

type Result = ActionResult | null;

/** The identity fields, shared by the add sheet and the record's own form. */
function IdentityFields({ client }: { client?: ClientRecord }) {
  return (
    <>
      <div>
        <label className="label" htmlFor="name">
          Registered name
          <Req />
        </label>
        <input id="name" name="name" className="input" defaultValue={client?.name} required />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="sector">
            Sector
          </label>
          <input id="sector" name="sector" className="input" defaultValue={client?.sector} />
        </div>
        <div>
          <label className="label" htmlFor="naceCode">
            NACE code
          </label>
          <input id="naceCode" name="naceCode" className="input" defaultValue={client?.naceCode} />
        </div>
      </div>

      <fieldset>
        <legend className="label">
          IAF codes
          <Hint text="The IAF sectors this client's activities fall in. The audit team and the technical reviewer must be allocated these codes for the client's standards (IAF MD 2)." />
        </legend>
        <div className="mt-1 grid max-h-44 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg border border-outline-variant px-3 py-2 sm:grid-cols-2">
          {Object.entries(IAF_CODES).map(([code, name]) => (
            <label key={code} className="flex cursor-pointer items-start gap-2 py-1 text-sm">
              <input
                type="checkbox"
                name="iafCodes"
                value={code}
                defaultChecked={parseIafCodes(client?.iafCodes).includes(Number(code))}
                className="mt-0.5 accent-primary"
              />
              <span>
                <span className="num font-medium">{code}</span> {name}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="country">
            Country
          </label>
          <input id="country" name="country" className="input" defaultValue={client?.country} />
        </div>
        <div>
          <label className="label" htmlFor="website">
            Website
          </label>
          <input id="website" name="website" className="input" defaultValue={client?.website} />
        </div>
      </div>

      <div>
        <label className="label" htmlFor="address">
          Registered address
        </label>
        <textarea id="address" name="address" className="input" defaultValue={client?.address} />
      </div>

      <fieldset className="rounded-xl border border-outline-variant px-4 py-3.5">
        <legend className="eyebrow px-1">Who we deal with</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="contactName">
              Name
            </label>
            <input
              id="contactName"
              name="contactName"
              className="input input-dense"
              defaultValue={client?.contactName}
            />
          </div>
          <div>
            <label className="label" htmlFor="contactPhone">
              Phone
            </label>
            <input
              id="contactPhone"
              name="contactPhone"
              className="input input-dense"
              defaultValue={client?.contactPhone}
            />
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="contactEmail">
              Email
            </label>
            <input
              id="contactEmail"
              name="contactEmail"
              type="email"
              className="input input-dense"
              defaultValue={client?.contactEmail}
            />
          </div>
          <div>
            <label className="label" htmlFor="billingEmail">
              Invoices to
            </label>
            <input
              id="billingEmail"
              name="billingEmail"
              type="email"
              className="input input-dense"
              defaultValue={client?.billingEmail}
              placeholder="Same as above"
            />
          </div>
        </div>
      </fieldset>
    </>
  );
}

/** Adding a client. A modal errand — you are not reading the register while you do it. */
export function ClientSheet() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(createClient, null as Result);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button className="btn" type="button" onClick={() => setOpen(true)}>
        <Plus size={16} aria-hidden />
        Add a client
      </button>

      <dialog ref={ref} onClose={() => setOpen(false)} className="sheet" aria-labelledby="new-client-title">
        <form action={action} className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Client register</p>
              <h2 id="new-client-title" className="mt-0.5 text-xl font-semibold tracking-tight">New client</h2>
              <p className="mt-0.5 text-xs text-muted">
                An organisation on the books. A certification cycle can be opened against it now or
                later.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {state?.error && <Callout tone="danger">{state.error}</Callout>}
            <IdentityFields />

            <div>
              <label className="label" htmlFor="employees">
                Employees at the head office
              </label>
              <input
                id="employees"
                name="employees"
                type="number"
                min={1}
                defaultValue={50}
                className="input"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" name="openLead" defaultChecked className="mt-0.5 accent-primary" />
              <span>
                Open a lead as well
                <span className="block text-xs text-muted">
                  Puts them on the sales board in the first column. Leave off to record the client
                  only.
                </span>
              </span>
            </label>

            <fieldset>
              <legend className="label">Standards of interest</legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {Object.entries(SCHEME_NAMES).map(([id, label]) => (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-primary/10"
                  >
                    <input type="checkbox" name="standards" value={id} className="accent-primary" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <footer className="flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
            <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
              {pending && <Spinner />}
              {pending ? "Adding…" : "Add client"}
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}

export type ClientRecord = {
  id: string;
  name: string;
  country: string;
  address: string;
  website: string;
  sector: string;
  naceCode: string;
  iafCodes: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingEmail: string;
  baseCurrency: string;
};

/** The record's own details, edited in place. */
export function ClientDetails({ client, currencies }: { client: ClientRecord; currencies: [code: string, name: string][] }) {
  // SettingsForm: a save toasts, a refusal toasts, and the typed values survive it.
  return (
    <SettingsForm action={updateClient.bind(null, client.id)} success="Client details saved" className="space-y-5 px-6 pb-6 pt-2">
      <IdentityFields client={client} />

      <div className="max-w-xs">
        <label className="label" htmlFor="baseCurrency">
          Reported in
        </label>
        <CurrencySelect id="baseCurrency" options={currencies} defaultValue={client.baseCurrency} />
      </div>

      <div className="flex items-center gap-3">
        <Submit busyText="Saving…">Save details</Submit>
      </div>
    </SettingsForm>
  );
}

export type ClientSite = {
  id: string;
  name: string;
  address: string;
  employees: number;
  processes: string;
  isHeadOffice: boolean;
  temporary: boolean;
};

/**
 * Sites, edited at the client rather than at one cycle — headcount drives the
 * duration calculation on every certification the organisation holds, so it is
 * one list, not a copy per file.
 */
export function ClientSites({
  organizationId,
  sites,
  locked,
}: {
  organizationId: string;
  sites: ClientSite[];
  locked: string | null;
}) {
  const [state, action, pending] = useActionState(
    addClientSite.bind(null, organizationId),
    null as Result,
  );
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const { confirm, notify } = useToast();
  const total = sites.reduce((n, s) => n + s.employees, 0);
  useEffect(() => {
    if (state?.created) notify("Site added");
  }, [state, notify]);

  return (
    <div>
      {locked && (
        <div className="px-6 pb-3">
          <Callout tone="info" title="Fixed by an approved audit programme">
            {locked}
          </Callout>
        </div>
      )}

      <table className="data">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th scope="col">Address</th>
            <th scope="col">Processes</th>
            <th scope="col" className="text-right">Employees</th>
            <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
          </tr>
        </thead>
        <tbody>
          {sites.map((s) => (
            <tr key={s.id}>
              <td>
                <div className="font-medium">{s.name}</div>
                <div className="stamp">
                  {s.isHeadOffice ? "Head office" : s.temporary ? "Temporary" : "Satellite"}
                </div>
              </td>
              <td className="text-on-surface-variant">{s.address || "—"}</td>
              <td className="text-on-surface-variant">{s.processes || "—"}</td>
              <td className="num text-right">{s.employees}</td>
              <td className="text-right">
                {sites.length > 1 && !locked && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      if (
                        !(await confirm(
                          `Remove ${s.name}? Headcount and audit duration are recalculated without it.`,
                          { tone: "danger", confirmLabel: "Remove" },
                        ))
                      )
                        return;
                      start(async () => {
                        const res = await removeClientSite(organizationId, s.id);
                        const refused = res && "error" in res ? (res.error ?? null) : null;
                        setError(refused);
                        if (!refused) notify(`${s.name} removed`);
                      });
                    }}
                  >
                    <Trash size={13} aria-hidden />
                    <span className="sr-only">Remove {s.name}</span>
                  </button>
                )}
              </td>
            </tr>
          ))}
          <tr>
            <td className="font-semibold">Total</td>
            <td colSpan={2} />
            <td className="num text-right font-semibold">{total}</td>
            <td />
          </tr>
        </tbody>
      </table>

      {(error || state?.error) && (
        <div className="px-6 pt-4">
          <Callout tone="danger">{error ?? state?.error}</Callout>
        </div>
      )}

      {!locked && (
        <form action={action} className="grid gap-3 border-t border-outline-variant px-6 py-5 sm:grid-cols-[1fr_1fr_9rem_8rem_auto]">
          <div>
            <label className="label" htmlFor="siteName">
              Add a site
            </label>
            <input id="siteName" name="name" className="input input-dense" required />
          </div>
          <div>
            <label className="label" htmlFor="siteAddress">
              Address
            </label>
            <input id="siteAddress" name="address" className="input input-dense" />
          </div>
          <div>
            <label className="label" htmlFor="siteKind">
              Kind
            </label>
            <select id="siteKind" name="kind" className="input input-dense" defaultValue="SATELLITE">
              <option value="SATELLITE">Satellite</option>
              <option value="HEAD_OFFICE">Head office</option>
              <option value="TEMPORARY">Temporary</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="siteEmployees">
              Employees
            </label>
            <input
              id="siteEmployees"
              name="employees"
              type="number"
              min={0}
              defaultValue={0}
              className="input input-dense"
            />
          </div>
          <div className="flex items-end">
            <button className="btn btn-quiet" type="submit" disabled={pending} aria-busy={pending}>
              {pending ? <Spinner /> : <Plus size={14} aria-hidden />}
              Add
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Opening the next certification for a client already on file. */
export function OpenCycle({ organizationId }: { organizationId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(
    openCycleForClient.bind(null, organizationId),
    null as Result,
  );

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button className="btn" type="button" onClick={() => setOpen(true)}>
        <Buildings size={16} aria-hidden />
        Open a certification
      </button>

      <dialog ref={ref} onClose={() => setOpen(false)} className="sheet" aria-labelledby="open-cycle-title">
        <form action={action} className="flex h-full flex-col">
          <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
            <div className="min-w-0 flex-1">
              <p className="eyebrow">New file</p>
              <h2 id="open-cycle-title" className="mt-0.5 text-xl font-semibold tracking-tight">Open a certification</h2>
              <p className="mt-0.5 text-xs text-muted">
                Starts as a lead against this client, in the first column of the sales board.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink"
            >
              <X size={18} aria-hidden />
              <span className="sr-only">Close</span>
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {state?.error && <Callout tone="danger">{state.error}</Callout>}

            <fieldset>
              <legend className="label">Standards</legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {Object.entries(SCHEME_NAMES).map(([id, label]) => (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-primary/10"
                  >
                    <input type="checkbox" name="standards" value={id} className="accent-primary" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label className="label" htmlFor="scopeStatement">
                Scope
                <Hint text="The activities, products or services the certificate will cover. It is printed on the proposal and the certificate." />
              </label>
              <textarea id="scopeStatement" name="scopeStatement" className="input" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="estimatedValue">
                  Estimated value
                </label>
                <input
                  id="estimatedValue"
                  name="estimatedValue"
                  type="number"
                  min={0}
                  className="input"
                />
              </div>
              <div>
                <label className="label" htmlFor="source">
                  Where it came from
                </label>
                <input id="source" name="source" className="input" placeholder="Existing client" />
              </div>
            </div>
          </div>

          <footer className="flex items-center gap-3 border-t border-outline-variant bg-surface-container px-6 py-3">
            <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
              {pending && <Spinner />}
              {pending ? "Opening…" : "Open it"}
            </button>
            <button className="btn btn-quiet" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
