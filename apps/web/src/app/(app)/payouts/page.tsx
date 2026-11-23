import Link from "next/link";
import { redirect } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { PayoutsService } from "api/staff/payouts.service";
import { currentActor } from "@/lib/session";
import { canEditSettings } from "@iinone/core/settings-access";
import { amountOf, EARNING_KINDS, EARNING_STATUSES } from "@iinone/core/payouts";
import { Empty, fmtDate, fmtMoneyExact, PageHeader, Stat, StatRow, Tag } from "@/components/ui";
import { PAYOUT_PEN, sums } from "@/lib/payouts-ui";

export const metadata = { title: "Payouts" };

/**
 * Money out. Lines are raised from completed audits, technical reviews and
 * decisions, and cash received on cycles a person sold; an administrator
 * approves them and records the payment run.
 */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await currentActor();
  if (!canEditSettings(actor.roles)) redirect(`/payouts/${actor.id}`);
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  const { summary, lines, totals, raised } = await api<Data<PayoutsService["register"]>>(`/payouts${status ? `?status=${status}` : ""}`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Commercial"
        title="Payouts"
        lead="Auditor day fees, review fees, sales commission and expense claims. Set each person's rates on their statement; lines are raised as work completes and cash comes in."
      />

      <StatRow>
        <Stat label="Pending approval" value={sums(totals.pending)} />
        <Stat label="Approved, unpaid" value={sums(totals.approved)} />
        <Stat label="Paid this year" value={sums(totals.paidYtd)} />
        <Stat label="New lines just raised" value={String(raised)} note="From work completed since the last look" />
      </StatRow>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">People</h2>
        </div>
        {summary.length === 0 ? (
          <Empty>Nobody has pay rates yet. Open a person below, or from Competence, and set their day rate, review fee or commission.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Rates</th>
                  <th scope="col">Pending</th>
                  <th scope="col">Approved</th>
                  <th scope="col">Paid this year</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/payouts/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                    </td>
                    <td className="text-sm text-muted">
                      {[p.auditDayRate && `${p.auditDayRate}/day`, p.reviewFee && `${p.reviewFee}/review`, p.commissionPercent && `${p.commissionPercent}% commission`]
                        .filter(Boolean)
                        .join(" · ") || "None set"}
                    </td>
                    <td className="num">{sums(p.pending)}</td>
                    <td className="num">{sums(p.approved)}</td>
                    <td className="num">{sums(p.paidYtd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddPerson />
      </section>

      <section className="panel">
        <div className="panel-head flex-wrap gap-2">
          <h2 className="panel-title">Lines</h2>
          <nav className="flex flex-wrap gap-1" aria-label="Filter">
            {[["", "Open and paid"], ...Object.entries(EARNING_STATUSES)].map(([k, label]) => (
              <Link key={k} href={k ? `/payouts?status=${k}` : "/payouts"} className={`btn btn-sm ${status === k ? "" : "btn-quiet"}`}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
        {lines.length === 0 ? (
          <Empty>No lines.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Person</th>
                  <th scope="col">Type</th>
                  <th scope="col">For</th>
                  <th scope="col" className="text-right">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className="num whitespace-nowrap">{fmtDate(l.earnedAt)}</td>
                    <td>
                      <Link href={`/payouts/${l.userId}`} className="hover:underline">
                        {l.user.name}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">{EARNING_KINDS[l.kind as keyof typeof EARNING_KINDS] ?? l.kind}</td>
                    <td className="max-w-md text-sm">
                      {l.cycleId ? (
                        <Link href={`/cycles/${l.cycleId}`} className="hover:underline">
                          {l.description}
                        </Link>
                      ) : (
                        l.description
                      )}
                    </td>
                    <td className="num whitespace-nowrap text-right">{fmtMoneyExact(amountOf(l), l.currency)}</td>
                    <td>
                      <Tag pen={PAYOUT_PEN[l.status]}>{EARNING_STATUSES[l.status as keyof typeof EARNING_STATUSES]}</Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Rates live on the statement; this is the way to a statement for someone not yet listed. */
async function AddPerson() {
  const people = await api<{ users: { id: string; name: string; organizationId: string | null; roles: string }[] }>("/settings/people");
  const staff = people.users.filter((u) => !u.organizationId && u.roles);
  return (
    <form action="/payouts/go" method="get" className="flex flex-wrap items-end gap-2 border-t border-outline-variant px-5 py-4 sm:px-6">
      <label className="label min-w-0 flex-1">
        Set up someone else
        <select name="id" className="input mt-1">
          {staff.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn btn-quiet" type="submit">
        Open statement
      </button>
    </form>
  );
}
