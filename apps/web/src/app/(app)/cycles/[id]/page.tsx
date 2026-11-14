import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { currentActor } from "@/lib/session";
import { REVIEW_OUTCOMES, REVIEW_TYPES, RISK_CATEGORIES, RISK_STATUSES, ROLES } from "@iinone/core/domain";
import { addRisk, addSite, recordReview, removeSite } from "@/app/actions";
import { sampleSize } from "@iinone/core/manday";
import Link from "next/link";
import { CASE_KINDS, CASE_OUTCOMES, CASE_STATES } from "@iinone/core/cases";
import { Callout, Empty, fmtMoneyExact, Hint, Req, STATUS_PEN, Tag, fmtDateIn } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";

export const metadata = { title: "Certification overview" };

/** The review this stage is waiting for, so the form opens on it rather than on the first in the list. */
const REVIEW_AT: Record<string, string> = {
  APPLICATION_REVIEW: "APPLICATION",
  TECHNICAL_REVIEW: "TECHNICAL",
  DECISION: "DECISION",
  SURVEILLANCE: "DECISION",
  RECERTIFICATION: "DECISION",
};

export default async function OverviewPage({ params, searchParams }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const { review } = await searchParams;
  const [{ cycle, overdue }, actor] = await Promise.all([api<Data<CyclesService["overview"]>>(`/cycles/${id}`), currentActor()]);

  const permanent = cycle.organization.sites.filter((s) => !s.temporary);
  const satellites = permanent.filter((s) => !s.isHeadOffice).length;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        {overdue.length > 0 && (
          <Callout
            tone="danger"
            title={`${overdue.length} ${overdue.length === 1 ? "invoice" : "invoices"} overdue on this client`}
          >
            {fmtMoneyExact(
              overdue.reduce((n, r) => n + r.totals.balance, 0),
              overdue[0].invoice.currency,
            )}{" "}
            outstanding, the oldest {Math.max(...overdue.map((r) => r.daysLate))} days past due.
            This does not block any certification activity — see Invoices to chase it.
          </Callout>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Scope</h2>
          </div>
          <p className="px-6 py-4 text-base leading-relaxed">
            {cycle.scopeStatement || (
              <span className="text-faint">
                No scope statement yet. It is drafted during application review.
              </span>
            )}
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Sites</h2>
            <span className="stamp">
              {permanent.reduce((n, s) => n + s.employees, 0)} employees ·{" "}
              {permanent.length} permanent
            </span>
          </div>

          <p className="border-b border-outline-variant px-4 py-2 text-sm text-muted">
            {satellites === 0 ? (
              <>
                <span className="text-ink">Single site.</span> Every audit covers the whole
                organisation; no sampling applies.
              </>
            ) : (
              <>
                <span className="text-ink">Multi-site.</span> {satellites} satellite site
                {satellites === 1 ? "" : "s"} beyond the head office, so each Stage 2 samples
                √{satellites} = {sampleSize(satellites)} of them under IAF MD 1 §9.1.2. The
                sample rotates so every site is visited across the cycle.
              </>
            )}
          </p>

          <table className="data">
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col" className="text-right">Employees</th>
                <th scope="col">Type</th>
                <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
              </tr>
            </thead>
            <tbody>
              {cycle.organization.sites.map((s) => (
                <tr key={s.id}>
                  <td className="font-sans">
                    {s.name}
                    {s.address && <div className="stamp">{s.address}</div>}
                  </td>
                  <td className="text-right">{s.employees}</td>
                  <td>
                    {s.temporary ? (
                      <Tag>Temporary</Tag>
                    ) : s.isHeadOffice ? (
                      <Tag pen="blue">Head office</Tag>
                    ) : (
                      <Tag>Satellite</Tag>
                    )}
                  </td>
                  <td className="text-right">
                    {cycle.organization.sites.length > 1 && (
                      <ActionForm action={removeSite.bind(null, cycle.id, s.id)} success="Site removed">
                        <ConfirmSubmit
                          message={`Remove ${s.name}? Headcount and audit duration are recalculated without it.`}
                          className="btn-text btn-sm"
                        >
                          Remove
                        </ConfirmSubmit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ActionForm
            action={addSite.bind(null, cycle.id)}
            success="Site added"
            className="grid gap-2 border-t border-outline-variant bg-ground p-4 sm:grid-cols-[1fr_1fr_90px_140px_auto]"
          >
            <input name="name" className="input" placeholder="Site name" aria-label="Site name" required />
            <input name="address" className="input" placeholder="Address" aria-label="Site address" />
            <input
              name="employees"
              type="number"
              min={0}
              defaultValue={0}
              className="input"
              aria-label="Employees"
            />
            <select name="kind" className="input" aria-label="Site type" defaultValue="SATELLITE">
              <option value="SATELLITE">Satellite</option>
              <option value="HEAD_OFFICE">Head office</option>
              <option value="TEMPORARY">Temporary</option>
            </select>
            <Submit busyText="Adding…">Add site</Submit>
          </ActionForm>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Impartiality risk register</h2>
          </div>
          {cycle.risks.length === 0 ? (
            <Empty>
              Nothing recorded. A cycle cannot be contracted until the impartiality risk from this
              relationship has been assessed.
            </Empty>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {cycle.risks.map((r) => (
                <li key={r.id} className="px-6 py-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="eyebrow">
                      {RISK_CATEGORIES[r.category as keyof typeof RISK_CATEGORIES] ?? r.category}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="stamp">
                        L{r.likelihood} × I{r.impact} = {r.likelihood * r.impact}
                      </span>
                      <Tag pen={STATUS_PEN[r.status] ?? "muted"}>{RISK_STATUSES[r.status as keyof typeof RISK_STATUSES] ?? r.status}</Tag>
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed">{r.description}</p>
                  {r.treatment && (
                    <p className="mt-1 border-l-2 border-pen-green pl-2 text-sm text-muted">
                      {r.treatment}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          <ActionForm action={addRisk.bind(null, cycle.id)} success="Risk recorded" className="grid gap-3 bg-ground p-6 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="category">
                Category
              </label>
              <select id="category" name="category" className="input">
                {Object.entries(RISK_CATEGORIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="likelihood">
                  Likelihood
                  <Hint text="1 (rare) to 5 (almost certain). The risk score is likelihood × impact." />
                </label>
                <input id="likelihood" name="likelihood" type="number" min={1} max={5} defaultValue={2} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="impact">
                  Impact
                  <Hint text="1 (negligible) to 5 (would compromise the certification decision)." />
                </label>
                <input id="impact" name="impact" type="number" min={1} max={5} defaultValue={3} className="input" />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="description">
                Risk
                <Req />
              </label>
              <textarea id="description" name="description" className="input" required />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="treatment">
                How it is controlled
              </label>
              <textarea id="treatment" name="treatment" className="input" />
            </div>
            <div>
              <Submit busyText="Recording…">Record risk</Submit>
            </div>
          </ActionForm>
        </section>
      </div>

      <div className="space-y-6">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Appeals and complaints</h2>
            <Link href={`/cases?cycle=${cycle.id}`} className="btn btn-quiet btn-sm">
              Record one
            </Link>
          </div>
          {cycle.cases.some((k) => k.kind === "APPEAL" && k.status !== "CLOSED") && (
            <div className="px-4 pt-3">
              <Callout tone="warn">An appeal is open. No certification decision can be taken until it is decided and closed (ISO 17021-1 §9.7).</Callout>
            </div>
          )}
          {cycle.cases.length === 0 ? (
            <Empty>None raised. Complaints received count towards the recertification decision (ISO 17021-1 §9.5.4).</Empty>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {cycle.cases.map((k) => (
                <li key={k.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <Link href={`/cases/${k.id}`} className="num font-medium hover:underline">
                    {k.reference}
                  </Link>
                  <span className="text-muted">{CASE_KINDS[k.kind as keyof typeof CASE_KINDS]}</span>
                  <span className="min-w-0 flex-1 truncate">{k.subject}</span>
                  <Tag pen={k.status === "CLOSED" ? "muted" : "amber"}>
                    {k.outcome ? CASE_OUTCOMES[k.outcome as keyof typeof CASE_OUTCOMES] : CASE_STATES[k.status as keyof typeof CASE_STATES]}
                  </Tag>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Reviews and decisions</h2>
          </div>
          {cycle.reviews.length === 0 ? (
            <Empty>No reviews recorded yet.</Empty>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {cycle.reviews.map((r) => (
                <li key={r.id} className="px-6 py-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-medium">
                      {REVIEW_TYPES[r.type as keyof typeof REVIEW_TYPES] ?? r.type}
                    </span>
                    <Tag pen={STATUS_PEN[r.outcome] ?? "muted"}>{REVIEW_OUTCOMES[r.outcome as keyof typeof REVIEW_OUTCOMES] ?? r.outcome}</Tag>
                  </div>
                  <div className="stamp mt-0.5">
                    {r.reviewer.name} · {fmtDateIn(r.completedAt, actor.zone)}
                  </div>
                  {r.comments && <p className="mt-1 text-sm text-muted">{r.comments}</p>}
                </li>
              ))}
            </ul>
          )}

          <ActionForm action={recordReview.bind(null, cycle.id)} success="Review recorded" className="space-y-3 bg-ground p-6">
            <div>
              <label className="label" htmlFor="type">
                Record a review as {actor.name}
              </label>
              <select
                id="type"
                name="type"
                className="input"
                defaultValue={typeof review === "string" && review in REVIEW_TYPES ? review : (REVIEW_AT[cycle.state] ?? "PRIMARY")}
              >
                {Object.entries(REVIEW_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <p className="help mt-1">
                Signed in as {actor.roles.map((r) => ROLES[r]).join(", ") || "no role"}.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="outcome">
                Outcome
              </label>
              <select id="outcome" name="outcome" className="input">
                <option value="APPROVED">Approved</option>
                <option value="RETURNED">Returned for more work</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="comments">
                Comments
              </label>
              <textarea id="comments" name="comments" className="input" />
            </div>
            <Submit busyText="Recording…">Record review</Submit>
          </ActionForm>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Audit trail</h2>
          </div>
          {cycle.auditLogs.length === 0 ? (
            <Empty>Nothing has happened on this cycle yet.</Empty>
          ) : (
            <ol className="divide-y divide-outline-variant">
              {cycle.auditLogs.map((l) => (
                <li key={l.id} className="flex gap-3 px-6 py-3">
                  <span className="num shrink-0 text-xs text-faint">{fmtDateIn(l.at, actor.zone)}</span>
                  <span className="min-w-0 text-sm">
                    {l.action}
                    {l.actor && <span className="text-muted"> · {l.actor.name}</span>}
                    {/* Where it came from: a client acting in the portal is not
                        the same event as an administrator acting here. */}
                    {l.detail && <span className="stamp ml-2">{l.detail}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
