import { api, type Data } from "@/lib/api";
import type { PlatformService } from "api/platform/platform.service";
import { ROLES, STATES, parseRoles, type State } from "@iinone/core/domain";
import { trend } from "@iinone/core/platform";
import { AreaChart, CountUp } from "@/components/platform/Charts";
import { fmtValue } from "@/components/platform/format";
import { ShareBars, Trend } from "@/components/platform/Figures";
import { SuspendControl, UserControls } from "@/components/platform/AccountControls";
import { Breadcrumb, Callout, Empty, PageHeader, Tag, fmtDateTime, fmtDateIn } from "@/components/ui";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Tenant" };

export default async function TenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { zone } = await currentActor();
  const { body, users, logs, activity, states, collected, openInvoices } = await api<Data<PlatformService["body"]>>(
    `/platform/bodies/${id}`,
  );
  const name = body.tradingName || body.slug;
  const c = body._count;

  const stats = [
    { label: "People", value: c.users },
    { label: "Client organisations", value: c.organizations },
    { label: "Certification cycles", value: c.cycles },
    { label: "Certificates", value: c.certificates },
    { label: "Open invoices", value: openInvoices },
    { label: "Appointments", value: c.appointments },
  ];

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ href: "/platform/tenants", label: "Tenants" }, { label: name }]} />
      <PageHeader
        eyebrow={`/${body.slug}${body.country ? ` · ${body.country}` : ""} · joined ${fmtDateIn(body.createdAt, zone)}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {name}
            {body.suspendedAt ? <Tag pen="red">Suspended</Tag> : <Tag pen="green">Active</Tag>}
          </span>
        }
        lead={[`/${body.slug}`, body.country, `joined ${fmtDateIn(body.createdAt, zone)}`, body.legalName !== name && body.legalName, body.email, body.accreditationBody && `Accredited by ${body.accreditationBody}`]
          .filter(Boolean)
          .join(" · ")}
        actions={<SuspendControl id={body.id} name={name} suspended={!!body.suspendedAt} />}
      />

      {body.suspendedAt && (
        <Callout tone="danger" title={`Suspended ${fmtDateIn(body.suspendedAt, zone)}`}>
          {body.suspendReason || "No reason recorded."} Nobody in this body can sign in until it is reactivated.
        </Callout>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="reveal rounded-xl border border-outline-variant bg-surface-container px-5 py-4">
            <dt className="eyebrow">{s.label}</dt>
            <dd className="num mt-1.5 text-2xl font-semibold text-ink">
              <CountUp value={s.value} />
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="reveal panel lg:col-span-2">
          <div className="panel-head flex-wrap gap-y-2">
            <div>
              <h2 className="panel-title">Activity</h2>
              <p className="stamp mt-0.5">Recorded actions per day, last 90 days</p>
            </div>
            <Trend pct={trend(activity)} label="45 days" />
          </div>
          <AreaChart points={activity} unit="day" label={`${name} activity per day, last 90 days`} />
        </section>

        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">Where cycles stand</h2>
          </div>
          {states.length === 0 ? (
            <Empty>No certification cycles yet.</Empty>
          ) : (
            <ShareBars rows={states.map((s) => ({ key: s.state, label: STATES[s.state as State] ?? s.state, value: s.count }))} />
          )}
          <div className="border-t border-outline-variant px-6 py-4">
            <p className="eyebrow">Collected, all time</p>
            <p className="num mt-1.5 text-sm font-semibold text-ink">
              {collected.length ? collected.map((r) => fmtValue(r.amount, "money", r.currency)).join(" · ") : "Nothing yet"}
            </p>
          </div>
        </section>
      </div>

      <section className="reveal panel overflow-hidden">
        <div className="panel-head flex-wrap gap-y-2">
          <h2 className="panel-title">People</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Roles</th>
                <th scope="col">Last sign-in</th>
                <th scope="col" className="text-right">
                  Account
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="font-semibold text-ink">{u.name}</div>
                    <div className="stamp">{u.email}</div>
                  </td>
                  <td className="max-w-xs text-xs text-muted">
                    {u.superAdmin && (
                      <span className="mb-1 block">
                        <Tag pen="blue">Operator</Tag>
                      </span>
                    )}
                    {parseRoles(u.roles)
                      .map((r) => ROLES[r])
                      .join(" · ") || "No role"}
                  </td>
                  <td className="num whitespace-nowrap text-muted">
                    {u.invited ? <Tag pen="amber">Invited</Tag> : u.lastSeen ? fmtDateTime(u.lastSeen, zone) : "—"}
                  </td>
                  <td>
                    <UserControls id={u.id} name={u.name} canImpersonate={!u.superAdmin && !body.suspendedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="reveal panel">
        <div className="panel-head flex-wrap gap-y-2">
          <h2 className="panel-title">Audit trail</h2>
          <span className="stamp">Latest 25</span>
        </div>
        {logs.length === 0 ? (
          <Empty>Nothing recorded yet.</Empty>
        ) : (
          <ol className="divide-y divide-outline-variant">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-6 py-3 text-sm">
                <span className="num w-36 shrink-0 text-xs text-muted">{fmtDateTime(l.at, zone)}</span>
                <span className={`font-medium ${l.action.startsWith("Platform:") ? "text-pen-indigo" : "text-ink"}`}>{l.action}</span>
                {l.detail && <span className="min-w-0 flex-1 truncate text-muted">{l.detail}</span>}
                {l.actor && <span className="stamp">{l.actor.name}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
