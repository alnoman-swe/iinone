"use client";

import { useState, useTransition, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";

import {
  clientDecideProposal,
  clientRemoveSite,
  clientRespondToFinding,
  clientSaveContact,
  clientSaveSite,
} from "@/app/portal-actions";
import { FINDING_STATES, FINDING_TYPES } from "@/lib/domain";
import { useToast } from "@/components/Toast";
import { fmtDate, fmtMoney, FINDING_PEN, STATUS_PEN, Tag } from "@/components/ui";

/** A portal action refuses by returning `{ error }` rather than throwing. */
const failure = (result: unknown): string | null =>
  typeof result === "object" && result !== null && "error" in result
    ? String((result as { error: unknown }).error)
    : null;

/** Shared plumbing: run a portal action, surface whatever refusal comes back. */
function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<unknown>) =>
    start(async () => {
      setError(null);
      const result = await fn();
      const message = failure(result);
      if (message) setError(message);
    });

  return { pending, error, run };
}

function Error({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="mt-2 text-xs font-medium text-pen-red">
      {children}
    </p>
  ) : null;
}

// -------------------------------------------------------------------- finding

export type PortalFinding = {
  id: string;
  reference: string;
  clause: string;
  type: string;
  status: string;
  description: string;
  correction: string;
  rootCause: string;
  correctiveAction: string;
  dueDate: string | null;
};

/**
 * A client answers a non-conformity; it moves to "response submitted" and waits
 * for an auditor. Nothing here can close it — that is the auditor's call.
 */
export function FindingResponse({ finding: f }: { finding: PortalFinding }) {
  const [open, setOpen] = useState(f.status === "OPEN");
  const { pending, error, run } = useAction();
  const answered = f.status !== "OPEN";
  const overdue = f.dueDate && f.status !== "CLOSED" && new Date(f.dueDate) < new Date();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(() => clientRespondToFinding(f.id, data));
  };

  return (
    <li className="px-6 py-4">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-baseline gap-3 text-left"
      >
        <span className="num shrink-0 text-xs text-muted">{f.reference}</span>
        <Tag pen={FINDING_PEN[f.type] ?? "muted"}>
          {FINDING_TYPES[f.type as keyof typeof FINDING_TYPES] ?? f.type}
        </Tag>
        <span className="min-w-0 flex-1 text-sm">{f.description}</span>
        <Tag pen={STATUS_PEN[f.status] ?? "muted"}>
          {FINDING_STATES[f.status as keyof typeof FINDING_STATES] ?? f.status}
        </Tag>
      </button>

      {f.dueDate && (
        <p className={`mt-1 text-xs ${overdue ? "font-medium text-pen-red" : "text-muted"}`}>
          Response due {fmtDate(f.dueDate)}
          {overdue && " — overdue"}
        </p>
      )}

      {open && (
        <form onSubmit={submit} className="mt-4 space-y-3 border-l-2 border-outline-variant pl-4">
          {f.clause && <p className="stamp">Clause {f.clause}</p>}

          <div>
            <label className="label" htmlFor={`corr-${f.id}`}>
              Correction — what you did immediately
            </label>
            <textarea
              id={`corr-${f.id}`}
              name="correction"
              rows={2}
              defaultValue={f.correction}
              disabled={f.status === "CLOSED"}
              className="input"
            />
          </div>

          <div>
            <label className="label" htmlFor={`root-${f.id}`}>
              Root cause — why it happened
            </label>
            <textarea
              id={`root-${f.id}`}
              name="rootCause"
              rows={2}
              defaultValue={f.rootCause}
              disabled={f.status === "CLOSED"}
              className="input"
            />
          </div>

          <div>
            <label className="label" htmlFor={`ca-${f.id}`}>
              Corrective action — what stops it recurring
            </label>
            <textarea
              id={`ca-${f.id}`}
              name="correctiveAction"
              rows={2}
              defaultValue={f.correctiveAction}
              disabled={f.status === "CLOSED"}
              className="input"
            />
          </div>

          {f.status !== "CLOSED" && (
            <div className="flex items-center gap-3">
              <button type="submit" className="btn btn-sm" disabled={pending}>
                {pending ? "Sending…" : answered ? "Update response" : "Submit response"}
              </button>
              <span className="help">
                Your auditor verifies the evidence before this finding is closed.
              </span>
            </div>
          )}
          <Error>{error}</Error>
        </form>
      )}
    </li>
  );
}

// ------------------------------------------------------------------- proposal

export function ProposalDecision({
  proposal,
}: {
  proposal: { id: string; version: number; total: number; currency: string; validUntil: string | null };
}) {
  const { pending, error, run } = useAction();
  const { confirm } = useToast();

  return (
    <div className="panel-body">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <div className="num text-2xl">{fmtMoney(proposal.total, proposal.currency)}</div>
          <p className="mt-1 text-xs text-muted">
            Proposal v{proposal.version}
            {proposal.validUntil && ` · valid until ${fmtDate(proposal.validUntil)}`}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className="btn btn-sm"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm(
                  `Accept proposal v${proposal.version} for ${fmtMoney(proposal.total, proposal.currency)}? This records your agreement and raises the fees.`,
                  { confirmLabel: "Accept" },
                )
              )
                run(() => clientDecideProposal(proposal.id, "ACCEPTED"));
            }}
          >
            Accept
          </button>
          <button
            className="btn btn-quiet btn-sm"
            disabled={pending}
            onClick={async () => {
              if (
                await confirm(`Decline proposal v${proposal.version}? We will be in touch to discuss it.`, {
                  confirmLabel: "Decline",
                })
              )
                run(() => clientDecideProposal(proposal.id, "DECLINED"));
            }}
          >
            Decline
          </button>
        </div>
      </div>
      <p className="help mt-3">
        Accepting records your agreement. We will confirm the contract and schedule your audit.
      </p>
      <Error>{error}</Error>
    </div>
  );
}

// ---------------------------------------------------------------------- sites

export type PortalSite = {
  id: string;
  name: string;
  address: string;
  employees: number;
  processes: string;
  isHeadOffice: boolean;
};

export function SiteEditor({ sites, locked }: { sites: PortalSite[]; locked: string | null }) {
  const [adding, setAdding] = useState(false);
  const { pending, error, run } = useAction();
  const { confirm } = useToast();

  const save = (siteId: string | null) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    run(async () => {
      const result = await clientSaveSite(siteId, data);
      if (!siteId && !failure(result)) {
        form.reset();
        setAdding(false);
      }
      return result;
    });
  };

  return (
    <div className="panel-body space-y-4">
      {locked && <p className="help">{locked}</p>}

      <ul className="divide-y divide-outline-variant">
        {sites.map((site) => (
          <li key={site.id} className="py-4 first:pt-0">
            <form onSubmit={save(site.id)} className="space-y-3">
              <SiteFields site={site} disabled={!!locked} />
              {!locked && (
                <div className="flex items-center gap-3">
                  <button type="submit" className="btn btn-quiet btn-sm" disabled={pending}>
                    Save {site.isHeadOffice ? "head office" : "site"}
                  </button>
                  {!site.isHeadOffice && (
                    <button
                      type="button"
                      className="btn-text btn-sm"
                      disabled={pending}
                      onClick={async () => {
                        if (
                          await confirm(`Remove ${site.name || "this site"} from your organisation?`, {
                            tone: "danger",
                            confirmLabel: "Remove",
                          })
                        )
                          run(() => clientRemoveSite(site.id));
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </form>
          </li>
        ))}
      </ul>

      {!locked &&
        (adding ? (
          <form onSubmit={save(null)} className="space-y-3 rounded-lg bg-surface-container-low p-4">
            <SiteFields site={null} disabled={false} />
            <div className="flex gap-2">
              <button type="submit" className="btn btn-sm" disabled={pending}>
                Add site
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button className="btn btn-quiet btn-sm" onClick={() => setAdding(true)}>
            Add a site
          </button>
        ))}

      <Error>{error}</Error>
    </div>
  );
}

/**
 * One site's fields, labelled. `site` null is the blank "add" form. Labels are
 * visible, not placeholders: a filled-in placeholder-only field is unlabelled.
 */
function SiteFields({ site, disabled }: { site: PortalSite | null; disabled: boolean }) {
  const id = site?.id ?? "new";
  const field = (name: string, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`${id}-${name}`}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        name={name}
        disabled={disabled}
        className="input input-dense"
        {...extra}
      />
    </div>
  );

  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
      {field("name", site?.isHeadOffice ? "Head office" : "Site name", {
        defaultValue: site?.name ?? "",
        required: true,
        className: "input input-dense font-semibold",
      })}
      {field("employees", "Employees", {
        type: "number",
        min: 0,
        inputMode: "numeric",
        defaultValue: site?.employees ?? 0,
      })}
      <div className="sm:col-span-2">
        {field("address", "Address", { defaultValue: site?.address ?? "", autoComplete: "street-address" })}
      </div>
      <div className="sm:col-span-2">
        {field("processes", "Processes carried out here", { defaultValue: site?.processes ?? "" })}
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- contact

export function ContactForm({
  organization: o,
}: {
  organization: {
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    address: string;
    website: string;
  };
}) {
  const { pending, error, run } = useAction();
  const [saved, setSaved] = useState(false);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setSaved(false);
    run(async () => {
      const result = await clientSaveContact(data);
      if (!failure(result)) setSaved(true);
      return result;
    });
  };

  const fields = [
    { name: "contactName", label: "Contact name", value: o.contactName, type: "text", auto: "name" },
    { name: "contactEmail", label: "Contact email", value: o.contactEmail, type: "email", auto: "email" },
    { name: "contactPhone", label: "Contact phone", value: o.contactPhone, type: "tel", auto: "tel" },
    { name: "address", label: "Registered address", value: o.address, type: "text", auto: "street-address" },
    // Plain text, not type="url": people type "acme.com" and a URL field rejects it.
    { name: "website", label: "Website", value: o.website, type: "text", auto: "url" },
  ];

  return (
    <form onSubmit={submit} className="panel-body space-y-3">
      {fields.map((f) => (
        <div key={f.name}>
          <label className="label" htmlFor={f.name}>
            {f.label}
          </label>
          <input
            id={f.name}
            name={f.name}
            type={f.type}
            defaultValue={f.value}
            autoComplete={f.auto}
            inputMode={f.auto === "url" ? "url" : undefined}
            className="input input-dense"
          />
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </button>
        <span role="status" className="text-xs text-pen-green">
          {saved ? "Saved." : ""}
        </span>
      </div>
      <Error>{error}</Error>
    </form>
  );
}
