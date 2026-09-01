"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";

import {
  clientDecideProposal,
  clientRemoveSite,
  clientRespondToFinding,
  clientSaveContact,
  clientSaveSite,
} from "@/app/portal-actions";
import { FINDING_STATES, FINDING_TYPES } from "@/lib/domain";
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
            onClick={() => run(() => clientDecideProposal(proposal.id, "ACCEPTED"))}
          >
            Accept
          </button>
          <button
            className="btn btn-quiet btn-sm"
            disabled={pending}
            onClick={() => run(() => clientDecideProposal(proposal.id, "DECLINED"))}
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
            <form onSubmit={save(site.id)} className="grid gap-3 sm:grid-cols-[1fr_7rem]">
              <div className="space-y-2">
                <input
                  name="name"
                  defaultValue={site.name}
                  disabled={!!locked}
                  aria-label="Site name"
                  className="input font-semibold"
                />
                <input
                  name="address"
                  defaultValue={site.address}
                  disabled={!!locked}
                  placeholder="Address"
                  aria-label="Site address"
                  className="input input-dense"
                />
                <input
                  name="processes"
                  defaultValue={site.processes}
                  disabled={!!locked}
                  placeholder="Processes carried out here"
                  aria-label="Processes"
                  className="input input-dense"
                />
              </div>
              <div className="space-y-2">
                <input
                  name="employees"
                  type="number"
                  min={0}
                  defaultValue={site.employees}
                  disabled={!!locked}
                  aria-label="Employees"
                  className="input input-dense"
                />
                {!locked && (
                  <>
                    <button type="submit" className="btn btn-quiet btn-sm w-full" disabled={pending}>
                      Save
                    </button>
                    {!site.isHeadOffice && (
                      <button
                        type="button"
                        className="btn-text text-xs"
                        disabled={pending}
                        onClick={() => run(() => clientRemoveSite(site.id))}
                      >
                        Remove
                      </button>
                    )}
                  </>
                )}
              </div>
            </form>
          </li>
        ))}
      </ul>

      {!locked &&
        (adding ? (
          <form onSubmit={save(null)} className="space-y-2 rounded-lg bg-surface-container-low p-4">
            <input name="name" placeholder="Site name" aria-label="New site name" className="input" required />
            <input name="address" placeholder="Address" aria-label="New site address" className="input input-dense" />
            <input
              name="employees"
              type="number"
              min={0}
              defaultValue={0}
              aria-label="Employees at new site"
              className="input input-dense"
            />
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
    { name: "contactName", label: "Contact name", value: o.contactName, type: "text" },
    { name: "contactEmail", label: "Contact email", value: o.contactEmail, type: "email" },
    { name: "contactPhone", label: "Contact phone", value: o.contactPhone, type: "tel" },
    { name: "address", label: "Registered address", value: o.address, type: "text" },
    { name: "website", label: "Website", value: o.website, type: "url" },
  ];

  return (
    <form onSubmit={submit} className="panel-body space-y-3">
      {fields.map((f) => (
        <div key={f.name}>
          <label className="label" htmlFor={f.name}>
            {f.label}
          </label>
          <input id={f.name} name={f.name} type={f.type} defaultValue={f.value} className="input input-dense" />
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </button>
        {saved && <span className="text-xs text-pen-green">Saved.</span>}
      </div>
      <Error>{error}</Error>
    </form>
  );
}
