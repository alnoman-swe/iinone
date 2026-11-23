import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PayoutsService } from "api/staff/payouts.service";
import { currentActor } from "@/lib/session";
import { parseRoles, ROLES } from "@iinone/core/domain";
import { amountOf, EARNING_KINDS, EARNING_STATUSES } from "@iinone/core/payouts";
import { addPayoutLine, advancePayouts, editPayoutLine, savePayRates } from "@/app/staff-actions";
import { ActionForm, Submit } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { PrintButton } from "@/components/PrintButton";
import { SaveBar, SettingsForm } from "@/components/SettingsForm";
import { Text } from "@/components/SettingsUI";
import { Breadcrumb, Callout, Empty, fmtDate, fmtMoneyExact, Stat, StatRow, Tag } from "@/components/ui";
import { PAYOUT_PEN, sums } from "@/lib/payouts-ui";

export const metadata = { title: "Payout statement" };

export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [s, actor] = await Promise.all([api<Data<PayoutsService["statement"]>>(`/payouts/${id}`), currentActor()]);
  const { user, lines, totals, editable, baseCurrency } = s;
  const self = user.id === actor.id;
  const pending = lines.filter((l) => l.status === "PENDING");
  const approved = lines.filter((l) => l.status === "APPROVED");

  return (
    <div className="space-y-5">
      <div className="no-print">
        <Breadcrumb items={editable ? [{ href: "/payouts", label: "Payouts" }, { label: user.name }] : [{ label: "My payouts" }]} />
      </div>

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="page-title">{user.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {parseRoles(user.roles).map((r) => ROLES[r]).join(" · ")} · {user.email}
          </p>
        </div>
        <div className="no-print flex gap-2">
          <Link href={`/competence/${user.id}`} className="btn btn-quiet">
            Competence file
          </Link>
          <PrintButton label="Print statement" />
        </div>
      </header>

      <StatRow>
        <Stat label="Pending approval" value={sums(totals.pending)} />
        <Stat label="Approved, unpaid" value={sums(totals.approved)} />
        <Stat label="Paid to date" value={sums(totals.paid)} />
        <Stat label="Rates" value={`${user.auditDayRate} · ${user.reviewFee} · ${user.commissionPercent}%`} note={`Day · review (${baseCurrency}) · commission`} />
      </StatRow>

      {editable && (
        <SettingsForm action={savePayRates.bind(null, user.id)} success="Rates saved" className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">Rates</h2>
          </div>
          <div className="panel-body grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Text name="auditDayRate" label={`Audit day rate (${baseCurrency})`} type="number" step="0.01" min="0" defaultValue={user.auditDayRate} help="Per audit day, split evenly across the paid team." />
            <Text name="reviewFee" label={`Review fee (${baseCurrency})`} type="number" step="0.01" min="0" defaultValue={user.reviewFee} help="Per technical review or certification decision." />
            <Text name="commissionPercent" label="Commission (%)" type="number" step="0.01" min="0" defaultValue={user.commissionPercent} help="Of cash received on cycles this person owns." />
          </div>
          <SaveBar note="New rates apply to lines raised from now on. Existing lines keep the rate they were raised at." />
        </SettingsForm>
      )}

      {editable && (pending.length > 0 || approved.length > 0) && (
        <section className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">Payment run</h2>
          </div>
          <div className="panel-body grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-sm">
                <strong>{pending.length}</strong> line(s) pending · {sums(totals.pending)}
              </p>
              {self ? (
                <p className="help mt-2">Your own lines need another administrator to approve them.</p>
              ) : (
                pending.length > 0 && (
                  <ActionForm action={advancePayouts.bind(null, user.id, "PENDING", "APPROVED")} success="Approved" className="mt-2">
                    <Submit busyText="Approving…">Approve all pending</Submit>
                  </ActionForm>
                )
              )}
            </div>
            <div>
              <p className="text-sm">
                <strong>{approved.length}</strong> line(s) approved · {sums(totals.approved)}
              </p>
              {approved.length > 0 && (
                <ActionForm action={advancePayouts.bind(null, user.id, "APPROVED", "PAID")} success="Recorded as paid" className="mt-2 flex flex-wrap items-end gap-2">
                  <input name="reference" className="input w-44" placeholder="Bank / cheque ref" required aria-label="Payment reference" />
                  <input name="paidAt" type="date" className="input w-40" aria-label="Paid on" />
                  <ConfirmSubmit message={`Record ${sums(totals.approved)} as paid to ${user.name}? Paid lines cannot be changed.`} className="btn">
                    Mark paid
                  </ConfirmSubmit>
                </ActionForm>
              )}
            </div>
          </div>
        </section>
      )}

      {!editable && (
        <Callout tone="info">Your earnings as the office records them. Ask a certification administrator if a line looks wrong.</Callout>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Statement</h2>
        </div>
        {lines.length === 0 ? (
          <Empty>Nothing yet. Lines appear as audits complete, reviews are recorded and clients pay.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col">For</th>
                  <th scope="col" className="text-right">
                    Qty × rate
                  </th>
                  <th scope="col" className="text-right">
                    Amount
                  </th>
                  <th scope="col">Status</th>
                  {editable && <th scope="col" className="no-print"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className={l.status === "VOID" ? "opacity-50" : ""}>
                    <td className="num whitespace-nowrap">{fmtDate(l.earnedAt)}</td>
                    <td className="whitespace-nowrap">{EARNING_KINDS[l.kind as keyof typeof EARNING_KINDS] ?? l.kind}</td>
                    <td className="max-w-md text-sm">
                      {l.description}
                      {l.status === "PAID" && <span className="help block">Paid {fmtDate(l.paidAt)} · ref {l.paidReference}</span>}
                      {l.status === "VOID" && <span className="help block">Void: {l.voidReason}</span>}
                    </td>
                    <td className="num whitespace-nowrap text-right text-sm text-muted">
                      {l.kind === "COMMISSION" ? `${(l.rate * 100).toFixed(2)}%` : `${l.qty} × ${l.rate}`}
                    </td>
                    <td className="num whitespace-nowrap text-right">{fmtMoneyExact(amountOf(l), l.currency)}</td>
                    <td>
                      <Tag pen={PAYOUT_PEN[l.status]}>{EARNING_STATUSES[l.status as keyof typeof EARNING_STATUSES]}</Tag>
                    </td>
                    {editable && (
                      <td className="no-print">
                        <LineActions userId={user.id} line={l} self={self} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editable && (
        <section className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">Add an expense or adjustment</h2>
          </div>
          <ActionForm action={addPayoutLine.bind(null, user.id)} success="Line added" className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-6 sm:items-end sm:px-6">
            <label className="label">
              Type
              <select name="kind" className="input mt-1">
                <option value="EXPENSE">Expense claim</option>
                <option value="ADJUSTMENT">Adjustment</option>
              </select>
            </label>
            <label className="label sm:col-span-2">
              Description
              <input name="description" className="input mt-1" required placeholder="Travel to Chattogram, 12–14 Nov" />
            </label>
            <label className="label">
              Amount
              <input name="amount" type="number" step="0.01" className="input num mt-1" required placeholder="Negative to deduct" />
            </label>
            <label className="label">
              Currency
              <input name="currency" className="input mt-1 uppercase" maxLength={3} defaultValue={baseCurrency} />
            </label>
            <label className="label">
              Date
              <input name="earnedAt" type="date" className="input mt-1" />
            </label>
            <div className="sm:col-span-6 flex justify-end">
              <Submit busyText="Adding…">Add line</Submit>
            </div>
          </ActionForm>
        </section>
      )}
    </div>
  );
}

type Line = Data<PayoutsService["statement"]>["lines"][number];

/** What can be done to one line from where it stands. Paid and void are final. */
function LineActions({ userId, line, self }: { userId: string; line: Line; self: boolean }) {
  if (line.status === "PAID" || line.status === "VOID") return null;
  const voidForm = (
    <ActionForm action={advancePayouts.bind(null, userId, line.status, "VOID")} success="Line voided" className="mt-2 flex gap-1">
      <input type="hidden" name="id" value={line.id} />
      <input name="reason" className="input input-dense w-36" placeholder="Why void" required aria-label="Reason" />
      <Submit className="btn-text btn-sm">Void</Submit>
    </ActionForm>
  );
  return (
    <details>
      <summary className="btn-text btn-sm cursor-pointer list-none">Change</summary>
      <div className="mt-2 w-72 space-y-2">
        {line.status === "PENDING" && (
          <>
            <ActionForm action={editPayoutLine.bind(null, userId, line.id)} success="Line updated" keep className="flex flex-wrap gap-1">
              <input name="qty" type="number" step="any" defaultValue={line.qty} className="input input-dense num w-20" aria-label="Quantity" />
              <input name="rate" type="number" step="any" defaultValue={line.rate} className="input input-dense num w-24" aria-label="Rate" />
              <Submit className="btn btn-sm btn-quiet">Save</Submit>
            </ActionForm>
            {!self && (
              <ActionForm action={advancePayouts.bind(null, userId, "PENDING", "APPROVED")} success="Approved">
                <input type="hidden" name="id" value={line.id} />
                <Submit className="btn btn-sm">Approve</Submit>
              </ActionForm>
            )}
          </>
        )}
        {line.status === "APPROVED" && (
          <ActionForm action={advancePayouts.bind(null, userId, "APPROVED", "PENDING")} success="Back to pending">
            <input type="hidden" name="id" value={line.id} />
            <Submit className="btn btn-sm btn-quiet">Back to pending</Submit>
          </ActionForm>
        )}
        {voidForm}
      </div>
    </details>
  );
}
