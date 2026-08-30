import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { REVIEW_TYPES, RISK_CATEGORIES, ROLES } from "@/lib/domain";
import { addRisk, recordReview } from "@/app/actions";
import { Empty, fmtDate, STATUS_PEN, Tag } from "@/components/ui";

export default async function OverviewPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, actor] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        organization: { include: { sites: true } },
        risks: { orderBy: { createdAt: "asc" } },
        reviews: { include: { reviewer: true }, orderBy: { createdAt: "asc" } },
        auditLogs: { include: { actor: true }, orderBy: { at: "desc" }, take: 25 },
      },
    }),
    currentActor(),
  ]);
  if (!cycle) notFound();

  const auditedByActor = false;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="panel">
          <div className="panel-head">
            <h2 className="eyebrow">Scope</h2>
            <span className="stamp">Appears verbatim on the certificate</span>
          </div>
          <p className="px-4 py-3 text-[15px] leading-relaxed">
            {cycle.scopeStatement || (
              <span className="text-faint">
                No scope statement yet. It is drafted during application review.
              </span>
            )}
          </p>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="eyebrow">Sites</h2>
            <span className="stamp">
              {cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees
            </span>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th>Site</th>
                <th className="text-right">Employees</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {cycle.organization.sites.map((s) => (
                <tr key={s.id}>
                  <td className="font-sans">{s.name}</td>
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
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="eyebrow">Impartiality risk register</h2>
            <span className="stamp">ISO 17021-1 §5.2</span>
          </div>
          {cycle.risks.length === 0 ? (
            <Empty>
              Nothing recorded. A cycle cannot be contracted until the impartiality risk from this
              relationship has been assessed.
            </Empty>
          ) : (
            <ul className="divide-y divide-hairline">
              {cycle.risks.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="eyebrow">
                      {RISK_CATEGORIES[r.category as keyof typeof RISK_CATEGORIES] ?? r.category}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="stamp">
                        L{r.likelihood} × I{r.impact} = {r.likelihood * r.impact}
                      </span>
                      <Tag pen={STATUS_PEN[r.status] ?? "muted"}>{r.status}</Tag>
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed">{r.description}</p>
                  {r.treatment && (
                    <p className="mt-1 border-l-2 border-pen-green pl-2 text-[13px] text-muted">
                      {r.treatment}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form action={addRisk.bind(null, cycle.id)} className="grid gap-3 border-t border-hairline p-4 sm:grid-cols-2">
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
                </label>
                <input id="likelihood" name="likelihood" type="number" min={1} max={5} defaultValue={2} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="impact">
                  Impact
                </label>
                <input id="impact" name="impact" type="number" min={1} max={5} defaultValue={3} className="input" />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="description">
                Risk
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
              <button className="btn" type="submit">
                Record risk
              </button>
            </div>
          </form>
        </section>
      </div>

      <div className="space-y-4">
        <section className="panel">
          <div className="panel-head">
            <h2 className="eyebrow">Reviews and decisions</h2>
            <span className="stamp">ISO 17021-1 §9.5</span>
          </div>
          {cycle.reviews.length === 0 ? (
            <Empty>No reviews recorded yet.</Empty>
          ) : (
            <ul className="divide-y divide-hairline">
              {cycle.reviews.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium">
                      {REVIEW_TYPES[r.type as keyof typeof REVIEW_TYPES] ?? r.type}
                    </span>
                    <Tag pen={STATUS_PEN[r.outcome] ?? "muted"}>{r.outcome}</Tag>
                  </div>
                  <div className="stamp mt-0.5">
                    {r.reviewer.name} · {fmtDate(r.completedAt)}
                  </div>
                  {r.comments && <p className="mt-1 text-[13px] text-muted">{r.comments}</p>}
                </li>
              ))}
            </ul>
          )}

          <form action={recordReview.bind(null, cycle.id)} className="space-y-3 border-t border-hairline p-4">
            <div>
              <label className="label" htmlFor="type">
                Record a review as {actor.name}
              </label>
              <select id="type" name="type" className="input">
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
            <button className="btn" type="submit">
              Record review
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="eyebrow">Audit trail</h2>
            <span className="stamp">Append-only</span>
          </div>
          {cycle.auditLogs.length === 0 ? (
            <Empty>Nothing has happened on this cycle yet.</Empty>
          ) : (
            <ol className="divide-y divide-hairline">
              {cycle.auditLogs.map((l) => (
                <li key={l.id} className="flex gap-3 px-4 py-2">
                  <span className="num shrink-0 text-[11px] text-faint">{fmtDate(l.at)}</span>
                  <span className="min-w-0 text-[13px]">
                    {l.action}
                    {l.actor && <span className="text-muted"> · {l.actor.name}</span>}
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
