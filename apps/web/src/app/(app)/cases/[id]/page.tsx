import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { CasesService } from "api/cases/cases.service";
import {
  CASE_CHANNELS,
  CASE_KINDS,
  CASE_OUTCOMES,
  CASE_STATES,
  DISCLOSURE,
  nextSteps,
} from "@iinone/core/cases";
import { closeCase, decideCase, linkCase, referCase, updateCase, validateCase } from "@/app/case-actions";
import { CaseStepForm } from "@/components/CaseForms";
import { BackLink, Callout, fmtDateTime, Tag, type Pen, Req, fmtDateIn } from "@/components/ui";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Appeal or complaint" };

const CASE_PEN: Record<string, Pen> = { RECEIVED: "amber", INVESTIGATING: "blue", DECIDED: "blue", CLOSED: "muted" };
const STEPS = ["RECEIVED", "INVESTIGATING", "DECIDED", "CLOSED"] as const;

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { zone } = await currentActor();
  const { case: c, history, staff, involved, cycles } = await api<Data<CasesService["one"]>>(`/cases/${id}`);
  const steps = nextSteps(c);
  const complaint = c.kind === "COMPLAINT";
  const noun = complaint ? "complaint" : "appeal";
  const out = new Set(involved);
  const reached = STEPS.indexOf(c.status as (typeof STEPS)[number]);
  const cycleId = c.cycle?.id ?? null;
  const deciders = staff.filter((p) => p.roles.some((r) => ["SCHEME_MANAGER", "DECISION_MAKER", "ADMIN"].includes(r)));

  return (
    <div className="space-y-4">
      <BackLink href="/cases">Appeals and complaints</BackLink>

      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <h1 className="page-title">{c.reference}</h1>
        <Tag pen={complaint ? "amber" : "blue"}>{CASE_KINDS[c.kind as keyof typeof CASE_KINDS]}</Tag>
        <Tag pen={CASE_PEN[c.status] ?? "muted"}>{CASE_STATES[c.status as keyof typeof CASE_STATES]}</Tag>
        {c.outcome && <Tag pen={c.outcome === "NOT_UPHELD" || c.outcome === "NOT_VALID" ? "muted" : "green"}>{CASE_OUTCOMES[c.outcome as keyof typeof CASE_OUTCOMES]}</Tag>}
        <p className="w-full text-base">{c.subject}</p>
      </header>

      <ol className="flex flex-wrap gap-2" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li
            key={s}
            className={`rounded-full border px-3 py-1 text-xs ${i <= reached ? "border-pen-green text-pen-green" : "border-outline-variant text-muted"}`}
            aria-current={i === reached ? "step" : undefined}
          >
            {i + 1}. {CASE_STATES[s]}
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">What was raised</h2>
              <span className="stamp">{CASE_CHANNELS[c.channel as keyof typeof CASE_CHANNELS] ?? c.channel}</span>
            </div>
            <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="eyebrow">Raised by</dt>
                <dd>
                  {c.raisedByName}
                  {c.raisedByEmail && <span className="text-muted"> · {c.raisedByEmail}</span>}
                </dd>
              </div>
              <div>
                <dt className="eyebrow">Received</dt>
                <dd>
                  {fmtDateTime(c.receivedAt, zone)}
                  {c.acknowledgedAt ? <span className="text-muted"> · acknowledged</span> : <span className="text-pen-amber"> · no email to acknowledge</span>}
                </dd>
              </div>
              <div>
                <dt className="eyebrow">Certification concerned</dt>
                <dd>
                  {c.cycle ? (
                    <Link href={`/cycles/${c.cycle.id}`} className="hover:underline">
                      {c.cycle.reference} · {c.organization?.name}
                    </Link>
                  ) : (
                    <span className="text-faint">Not linked</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="eyebrow">Handler</dt>
                <dd>{c.handler?.name ?? <span className="text-faint">Assigned at validation</span>}</dd>
              </div>
              {complaint && (
                <div>
                  <dt className="eyebrow">About</dt>
                  <dd>{c.aboutClient ? "A certified client (referred under §9.8.4)" : "Our own work"}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="eyebrow">Description</dt>
                <dd className="mt-1 whitespace-pre-wrap leading-relaxed">{c.description}</dd>
              </div>
            </dl>
          </section>

          {c.decision && (
            <section className="panel">
              <div className="panel-head">
                <h2 className="panel-title">Decision</h2>
                <span className="stamp">
                  {c.decidedBy?.name} · {fmtDateIn(c.decidedAt, zone)}
                </span>
              </div>
              <dl className="space-y-3 p-4 text-sm">
                <div>
                  <dt className="eyebrow">Decision and reasons</dt>
                  <dd className="mt-1 whitespace-pre-wrap leading-relaxed">{c.decision}</dd>
                </div>
                {c.correctiveAction && (
                  <div>
                    <dt className="eyebrow">Correction and corrective action</dt>
                    <dd className="mt-1 whitespace-pre-wrap leading-relaxed">{c.correctiveAction}</dd>
                  </div>
                )}
                {c.referredToClientAt && (
                  <div>
                    <dt className="eyebrow">Referred to the client</dt>
                    <dd>{fmtDateIn(c.referredToClientAt, zone)}</dd>
                  </div>
                )}
                {c.publicDisclosure && (
                  <div>
                    <dt className="eyebrow">Publication</dt>
                    <dd>{DISCLOSURE[c.publicDisclosure as keyof typeof DISCLOSURE]}</dd>
                  </div>
                )}
                {c.closedAt && (
                  <div>
                    <dt className="eyebrow">Formally closed</dt>
                    <dd>{fmtDateIn(c.closedAt, zone)}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">History</h2>
            </div>
            <ol className="divide-y divide-outline-variant">
              {history.map((h) => (
                <li key={h.id} className="px-4 py-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="font-medium">{h.action}</span>
                    <span className="stamp">
                      {fmtDateTime(h.at, zone)} · {h.actor?.name ?? "the system"}
                    </span>
                  </div>
                  {h.detail && <p className="mt-0.5 whitespace-pre-wrap text-muted">{h.detail}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          {c.status === "CLOSED" ? (
            <Callout tone="info">This {noun} is closed. Its record and history are kept with the client file.</Callout>
          ) : (
            <section className="panel divide-y divide-outline-variant">
              <div className="panel-head">
                <h2 className="panel-title">Next step</h2>
              </div>

              {steps.validate && (
                <CaseStepForm
                  action={validateCase.bind(null, c.id, cycleId)}
                  title={`Validate the ${noun}`}
                  lead={`Is it about certification work we are responsible for (§9.8.3)? If so, assign someone not involved in its subject (${complaint ? "§9.8.9" : "§9.7.2"}). If not, give reasons: they are sent to ${c.raisedByName}.`}
                  submit="Validate"
                >
                  <fieldset className="flex gap-4 text-sm">
                    <label className="flex items-center gap-1.5">
                      <input type="radio" name="valid" value="yes" defaultChecked /> Valid
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="radio" name="valid" value="no" /> Not valid
                    </label>
                  </fieldset>
                  <label className="block">
                    <span className="eyebrow mb-1 block">Handler</span>
                    <select name="handlerId" className="input" defaultValue="">
                      <option value="">Choose who handles it…</option>
                      {staff.map((p) => (
                        <option key={p.id} value={p.id} disabled={out.has(p.id)}>
                          {p.name}
                          {out.has(p.id) ? " (involved in the subject)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  {complaint && (
                    <>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="aboutClient" defaultChecked={c.aboutClient} /> About a client we certify
                      </label>
                      <label className="block">
                        <span className="eyebrow mb-1 block">Names a member of our staff?</span>
                        <select name="subjectUserId" className="input" defaultValue="">
                          <option value="">No one in particular</option>
                          {staff.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  <label className="block">
                    <span className="eyebrow mb-1 block">Note, or reasons it is not valid</span>
                    <textarea name="note" className="input" rows={3} />
                  </label>
                </CaseStepForm>
              )}

              {steps.update && (
                <CaseStepForm
                  action={updateCase.bind(null, c.id, cycleId)}
                  title="Investigation and progress"
                  lead="Notes stay internal. A progress report goes to whoever raised it (§9.7.6, §9.8.8)."
                  submit="Save"
                  done="Saved."
                >
                  {c.status === "INVESTIGATING" && (
                    <label className="block">
                      <span className="eyebrow mb-1 block">Investigation notes (internal)</span>
                      <textarea name="investigation" className="input" rows={5} defaultValue={c.investigation} />
                    </label>
                  )}
                  <label className="block">
                    <span className="eyebrow mb-1 block">Progress report or note</span>
                    <textarea name="message" className="input" rows={3} />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="notify" /> Email this to {c.raisedByName}
                  </label>
                </CaseStepForm>
              )}

              {steps.refer && (
                <CaseStepForm
                  action={referCase.bind(null, c.id, cycleId)}
                  title="Refer to the certified client"
                  lead={`§9.8.4: a valid complaint about a certified client is referred to that client, who is asked to consider it against their management system. Sent to ${c.organization?.name ?? "the client"}.`}
                  submit="Refer to client"
                >
                  <label className="block">
                    <span className="eyebrow mb-1 block">What to tell them (the complaint itself if left blank)</span>
                    <textarea name="message" className="input" rows={3} />
                  </label>
                </CaseStepForm>
              )}

              {steps.decide && (
                <CaseStepForm
                  action={decideCase.bind(null, c.id, cycleId)}
                  title="Decide"
                  lead={`Taken by someone not previously involved in the subject (${complaint ? "§9.8.9" : "§9.7.7"}). The decision and its reasons are sent to ${c.raisedByName}. Can decide: ${deciders.filter((p) => !out.has(p.id)).map((p) => p.name).join(", ") || "nobody uninvolved holds the role"}.`}
                  submit="Record decision"
                >
                  <label className="block">
                    <span className="eyebrow mb-1 block">Outcome</span>
                    <select name="outcome" className="input" defaultValue="" required>
                      <option value="" disabled>
                        Choose…
                      </option>
                      <option value="UPHELD">Upheld</option>
                      <option value="PARTLY_UPHELD">Partly upheld</option>
                      <option value="NOT_UPHELD">Not upheld</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="eyebrow mb-1 block">
                      Decision and reasons
                      <Req />
                    </span>
                    <textarea name="decision" className="input" rows={4} required />
                  </label>
                  <label className="block">
                    <span className="eyebrow mb-1 block">Correction and corrective action (if upheld)</span>
                    <textarea name="correctiveAction" className="input" rows={3} />
                  </label>
                  {complaint && <DisclosureSelect />}
                </CaseStepForm>
              )}

              {steps.close && (
                <CaseStepForm
                  action={closeCase.bind(null, c.id, cycleId)}
                  title="Close with a formal notice"
                  lead={`Sends ${c.raisedByName} formal notice that the process has ended (${complaint ? "§9.8.10" : "§9.7.8"}).`}
                  submit="Close"
                >
                  {c.outcome !== "NOT_VALID" && (
                    <label className="block">
                      <span className="eyebrow mb-1 block">Correction and corrective action taken</span>
                      <textarea name="correctiveAction" className="input" rows={3} defaultValue={c.correctiveAction} />
                    </label>
                  )}
                  {complaint && c.outcome !== "NOT_VALID" && <DisclosureSelect value={c.publicDisclosure} />}
                  <label className="block">
                    <span className="eyebrow mb-1 block">Closing note to {c.raisedByName}</span>
                    <textarea name="note" className="input" rows={2} />
                  </label>
                </CaseStepForm>
              )}
            </section>
          )}

          {c.status !== "CLOSED" && (
            <section className="panel">
              <CaseStepForm
                action={linkCase.bind(null, c.id, cycleId)}
                title="Certification concerned"
                lead="Link it so independence is checked against who audited and decided, and the decision maker sees it on the file."
                submit="Save link"
                done="Saved."
              >
                <select name="cycleId" className="input" defaultValue={c.cycle?.id ?? ""}>
                  <option value="">Not linked</option>
                  {cycles.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.reference} · {y.organization.name}
                    </option>
                  ))}
                </select>
              </CaseStepForm>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** §9.8.11: whether the complaint and its resolution may be made public, agreed with both parties. */
function DisclosureSelect({ value = "" }: { value?: string }) {
  return (
    <label className="block">
      <span className="eyebrow mb-1 block">Publication (agreed with the client and complainant)</span>
      <select name="publicDisclosure" className="input" defaultValue={value}>
        <option value="">Not yet agreed</option>
        <option value="NOT_AGREED">Not to be published</option>
        <option value="AGREED">Agreed to publish</option>
      </select>
    </label>
  );
}
