"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { Lock, Signature, Trash, UploadIcon, X } from "@/components/icons";
import { SignaturePad } from "@/components/SignaturePad";

import {
  clientDecideProposal,
  clientDeleteFile,
  clientRemoveSite,
  clientUploadFile,
  clientRespondToFinding,
  clientSaveContact,
  clientSaveSite,
} from "@/app/portal-actions";
import { FINDING_STATES, FINDING_TYPES } from "@iinone/core/domain";
import { useToast } from "@/components/Toast";
import { fmtDate, fmtMoney, FINDING_PEN, STATUS_PEN, Tag, Spinner, Req } from "@/components/ui";

/** A portal action refuses by returning `{ error }` rather than throwing. */
const failure = (result: unknown): string | null =>
  typeof result === "object" && result !== null && "error" in result
    ? String((result as { error: unknown }).error)
    : null;

/** Shared plumbing: run a portal action, surface the refusal or confirm the success. */
function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();

  const run = (fn: () => Promise<unknown>, done?: string) =>
    start(async () => {
      setError(null);
      const result = await fn();
      const message = failure(result);
      if (message) setError(message);
      else if (done) notify(done);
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
  /** Computed on the server against the office's date (todayIn(bodyZone)). */
  overdue: boolean;
};

/**
 * A client answers a non-conformity; it moves to "response submitted" and waits
 * for an auditor. Nothing here can close it — that is the auditor's call.
 */
export function FindingResponse({
  finding: f,
  evidence = [],
  uploadHref,
}: {
  finding: PortalFinding;
  /** Files already sent as evidence for this finding. */
  evidence?: { id: string; name: string }[];
  uploadHref?: string;
}) {
  const [open, setOpen] = useState(f.status === "OPEN");
  const { pending, error, run } = useAction();
  const answered = f.status !== "OPEN";
  const overdue = f.overdue;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(() => clientRespondToFinding(f.id, data), "Response sent. Your auditor will review it.");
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

          <div>
            <p className="label">Evidence</p>
            {evidence.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {evidence.map((e) => (
                  <li key={e.id}>
                    <a href={`/api/files/${e.id}`} className="tag bg-surface-container-low text-ink hover:text-primary">
                      {e.name}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="help">No files yet. Records, photos or updated procedures help your auditor close this faster.</p>
            )}
            {uploadHref && f.status !== "CLOSED" && (
              <a href={uploadHref} className="mt-2 inline-block text-xs font-semibold text-primary hover:underline">
                Upload evidence
              </a>
            )}
          </div>

          {f.status !== "CLOSED" && (
            <div className="flex items-center gap-3">
              <button type="submit" className="btn btn-sm" disabled={pending} aria-busy={pending}>
                {pending && <Spinner />}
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
  organizationName,
}: {
  proposal: { id: string; version: number; total: number; currency: string; validUntil: string | null };
  organizationName: string;
}) {
  const { pending, error, run } = useAction();
  const { confirm } = useToast();
  const [signing, setSigning] = useState(false);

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
          <button className="btn btn-sm" disabled={pending} onClick={() => setSigning(true)}>
            <Signature size={15} aria-hidden /> Accept and sign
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
                run(() => clientDecideProposal(proposal.id, "DECLINED"), "Proposal declined. We will be in touch.");
            }}
          >
            Decline
          </button>
        </div>
      </div>
      <p className="help mt-3">
        Accepting is signed electronically. We will then confirm the contract and schedule your audit.
      </p>
      <Error>{error}</Error>

      <SignProposal
        open={signing}
        onClose={() => setSigning(false)}
        proposal={proposal}
        organizationName={organizationName}
      />
    </div>
  );
}

/**
 * The acceptance, as a signature: who is signing and in what capacity, a
 * drawn (or adopted) mark, and an explicit agreement to be bound. The same
 * drawer the rest of the app uses for a focused errand.
 */
function SignProposal({
  open,
  onClose,
  proposal,
  organizationName,
}: {
  open: boolean;
  onClose: () => void;
  proposal: { id: string; version: number; total: number; currency: string };
  organizationName: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { pending, error, run } = useAction();
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [mark, setMark] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const ready = name.trim().length >= 2 && !!mark && consent;
  const amount = fmtMoney(proposal.total, proposal.currency);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !mark) return;
    run(async () => {
      const result = await clientDecideProposal(proposal.id, "ACCEPTED", {
        signerName: name,
        signerTitle: title,
        signature: mark,
        consent,
      });
      if (!failure(result)) onClose();
      return result;
    }, "Proposal signed and accepted. We will confirm the contract.");
  };

  return (
    <dialog ref={ref} onClose={onClose} className="sheet" aria-labelledby="sign-title">
      <form onSubmit={submit} className="flex h-full flex-col">
        <header className="flex items-start gap-3 border-b border-outline-variant px-6 py-5">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Proposal v{proposal.version}</p>
            <h2 id="sign-title" className="mt-0.5 text-xl font-semibold tracking-tight">
              Accept and sign
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {organizationName} · <span className="num">{amount}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-sm p-1.5 text-muted hover:bg-charcoal-100 hover:text-ink">
            <X size={18} aria-hidden />
            <span className="sr-only">Close</span>
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="signerName">
                Full name
                <Req />
              </label>
              <input
                id="signerName"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                maxLength={120}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="signerTitle">
                Position
              </label>
              <input
                id="signerTitle"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoComplete="organization-title"
                placeholder="e.g. Managing Director"
                maxLength={120}
              />
            </div>
          </div>

          <div>
            <p className="label">Signature</p>
            <SignaturePad onChange={setMark} adopt={name} />
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-outline-variant p-4 text-sm leading-relaxed">
            <input
              type="checkbox"
              className="mt-1"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              I am authorised to sign for <strong>{organizationName}</strong> and accept proposal v{proposal.version},
              including fees of <strong className="num">{amount}</strong>. I agree that this electronic signature
              is as binding as one made by hand.
            </span>
          </label>

          <p className="help">
            With your signature we record your name and position, the date and time, and the network address
            you signed from. A copy appears on the proposal for both parties.
          </p>
          <Error>{error}</Error>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-outline-variant px-6 py-4">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={!ready || pending}>
            {pending ? "Signing…" : "Sign and accept"}
          </button>
        </footer>
      </form>
    </dialog>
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
    }, siteId ? "Site saved." : "Site added.");
  };

  return (
    <div className="panel-body space-y-4">
      {locked && (
        <div className="flex items-start gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3">
          <Lock size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <p className="text-sm text-muted">{locked}</p>
        </div>
      )}

      <ul className="space-y-3">
        {sites.map((site) => (
          <li key={site.id} className="rounded-xl border border-outline-variant p-4">
            <form onSubmit={save(site.id)} className="space-y-3">
              <SiteFields site={site} disabled={!!locked} />
              {!locked && (
                <div className="flex flex-row-reverse items-center gap-3">
                  <button type="submit" className="btn btn-quiet btn-sm" disabled={pending}>
                    Save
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
                          run(() => clientRemoveSite(site.id), "Site removed.");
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

      {locked ? (
        <button className="btn btn-quiet btn-sm" disabled title={locked}>
          <Lock size={14} aria-hidden />
          Add a site
        </button>
      ) : (
        adding ? (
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
        )
      )}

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
    <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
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
      <div className="col-span-2 grid gap-3 md:grid-cols-2">
        {field("address", "Address", { defaultValue: site?.address ?? "", autoComplete: "street-address" })}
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
    }, "Contact details saved.");
  };

  const fields = [
    { name: "contactName", label: "Contact name", value: o.contactName, type: "text", auto: "name" },
    { name: "contactEmail", label: "Contact email", value: o.contactEmail, type: "email", auto: "email" },
    { name: "contactPhone", label: "Contact phone", value: o.contactPhone, type: "tel", auto: "tel" },
    // Plain text, not type="url": people type "acme.com" and a URL field rejects it.
    { name: "website", label: "Website", value: o.website, type: "text", auto: "url" },
    { name: "address", label: "Registered address", value: o.address, type: "text", auto: "street-address" },
  ];

  return (
    <form onSubmit={submit} className="panel-body grid gap-3 sm:grid-cols-2">
      {fields.map((f) => (
        <div key={f.name} className={f.name === "address" ? "sm:col-span-2" : undefined}>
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
      <div className="flex items-center gap-3 pt-1 sm:col-span-2">
        <button type="submit" className="btn btn-sm" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {pending ? "Saving…" : "Save details"}
        </button>
        <span role="status" className="text-xs text-pen-green">
          {saved ? "Saved." : ""}
        </span>
      </div>
      <div className="sm:col-span-2">
        <Error>{error}</Error>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------- files

/**
 * Send us files. The input covers the whole drop zone, so dragging a file onto
 * it is the browser's own behaviour rather than a drag library's.
 */
export function FileUpload({
  cycleId,
  findings,
  preselect = "",
}: {
  cycleId: string;
  /** Findings a file can be evidence for. */
  findings: { id: string; reference: string; description: string }[];
  preselect?: string;
}) {
  const { pending, error, run } = useAction();
  const [names, setNames] = useState<string[]>([]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    // The select carries either a category or "finding:<id>".
    const kind = String(data.get("kind") ?? "");
    if (kind.startsWith("finding:")) data.set("findingId", kind.slice(8));
    else data.set("category", kind);
    run(async () => {
      const result = await clientUploadFile(cycleId, data);
      if (!failure(result)) {
        form.reset();
        setNames([]);
      }
      return result;
    }, names.length > 1 ? `${names.length} files uploaded.` : "File uploaded.");
  };

  return (
    <form onSubmit={submit} className="panel-body space-y-4">
      <div className="relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-outline-variant bg-surface-container-low px-6 py-8 text-center transition-colors focus-within:border-primary hover:border-primary">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-wash text-primary">
          <UploadIcon size={20} aria-hidden />
        </span>
        <p className="text-sm font-semibold">
          {names.length ? names.join(", ") : "Drop files here, or click to choose"}
        </p>
        <p className="text-xs text-muted">PDF, Word, Excel, PowerPoint, images, CSV, text or ZIP. Up to 10 MB each.</p>
        <input
          type="file"
          name="file"
          multiple
          required
          aria-label="Files to upload"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.png,.jpg,.jpeg,.webp,.zip"
          onChange={(e) => setNames([...(e.currentTarget.files ?? [])].map((f) => f.name))}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="upload-kind">
            What is it?
          </label>
          <select id="upload-kind" name="kind" defaultValue={preselect ? `finding:${preselect}` : "MS_DOCS"} className="input">
            <option value="MS_DOCS">Management system documentation</option>
            {findings.length > 0 && (
              <optgroup label="Evidence for a finding">
                {findings.map((f) => (
                  <option key={f.id} value={`finding:${f.id}`}>
                    {f.reference} {f.description.slice(0, 60)}
                  </option>
                ))}
              </optgroup>
            )}
            <option value="OTHER">Something else we asked for</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="upload-note">
            Note for us <span className="font-normal text-muted">(optional)</span>
          </label>
          <input id="upload-note" name="note" className="input" placeholder="e.g. Quality manual, rev 4" />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button className="btn" type="submit" disabled={pending} aria-busy={pending}>
          {pending && <Spinner />}
          {pending ? "Uploading…" : "Upload"}
        </button>
      </div>
      <Error>{error}</Error>
    </form>
  );
}

export function DeleteFile({ id, name }: { id: string; name: string }) {
  const { pending, error, run } = useAction();
  const { confirm } = useToast();
  return (
    <>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        disabled={pending}
        aria-label={`Remove ${name}`}
        onClick={async () => {
          if (await confirm(`Remove ${name}? We will no longer have it on file.`, { tone: "danger", confirmLabel: "Remove" }))
            run(() => clientDeleteFile(id), "File removed.");
        }}
      >
        <Trash size={14} aria-hidden />
      </button>
      <Error>{error}</Error>
    </>
  );
}
