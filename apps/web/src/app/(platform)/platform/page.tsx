import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PlatformService } from "api/platform/platform.service";
import { STATES, type State } from "@iinone/core/domain";
import { trend } from "@iinone/core/platform";
import { AreaChart, ColumnChart, CountUp } from "@/components/platform/Charts";
import { fmtValue } from "@/components/platform/format";
import { ShareBars, Trend } from "@/components/platform/Figures";
import { Empty, Tag, fmtDateIn } from "@/components/ui";
import { ArrowRight } from "@/components/icons";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Overview" };

export default async function PlatformOverview() {
  const { zone } = await currentActor();
  const o = await api<Data<PlatformService["overview"]>>("/platform/overview");
  const t = o.totals;
  const events = o.activity.reduce((s, b) => s + b.value, 0);
  const lead = o.revenue[0];

  return (
    <div className="space-y-6">
      <section className="desk">
        <div className="desk-head">
          <p className="desk-role">PLATFORM CONSOLE</p>
          <h1 className="desk-title">
            {t.bodies} certification bod{t.bodies === 1 ? "y" : "ies"}, one view
          </h1>
          <p className="desk-lead">
            Usage, money and lifecycle across every tenant. Open a tenant to manage its account and its people.
          </p>
        </div>
        <dl className="desk-row">
          <div className="desk-stat desk-lead-stat pc-kpi">
            <dt className="desk-label">Tenants</dt>
            <dd>
              <span className="desk-value">
                <CountUp value={t.bodies} />
              </span>
              <span className="desk-note">{t.suspended ? `${t.suspended} suspended` : "All active"}</span>
            </dd>
          </div>
          <div className="desk-stat pc-kpi">
            <dt className="desk-label">Active people</dt>
            <dd>
              <span className="desk-value">
                <CountUp value={t.activeUsers} />
              </span>
              <span className="desk-note">
                Signed in, last 30 days · of {(t.staff + t.clients).toLocaleString("en-US")}
              </span>
            </dd>
          </div>
          <div className="desk-stat pc-kpi">
            <dt className="desk-label">Certification cycles</dt>
            <dd>
              <span className="desk-value">
                <CountUp value={t.cycles} />
              </span>
              <span className="desk-note">For {t.orgs.toLocaleString("en-US")} client organisations</span>
            </dd>
          </div>
          <div className="desk-stat pc-kpi">
            <dt className="desk-label">Active certificates</dt>
            <dd>
              <span className="desk-value">
                <CountUp value={t.activeCerts} />
              </span>
              <span className="desk-note">Live on registers now</span>
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="reveal panel lg:col-span-2">
          <div className="panel-head flex-wrap gap-y-2">
            <div>
              <h2 className="panel-title">Platform activity</h2>
              <p className="stamp mt-0.5">Recorded actions per day, every tenant, last 30 days</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="num text-sm font-semibold text-ink">{events.toLocaleString("en-US")}</span>
              <Trend pct={trend(o.activity)} label="15 days" />
            </div>
          </div>
          <AreaChart points={o.activity} unit="day" label="Platform activity per day, last 30 days" />
        </section>

        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <div>
              <h2 className="panel-title">Collected</h2>
              <p className="stamp mt-0.5">Payments received, last 12 months</p>
            </div>
            <Trend pct={trend(o.revenueByMonth)} label="6 mo" />
          </div>
          <div className="px-6 pt-4">
            <div className="num font-display text-3xl font-semibold tracking-tight text-ink">
              <CountUp value={lead?.amount ?? 0} fmt="money" currency={o.revenueCurrency} />
            </div>
            {o.revenue.length > 1 && (
              <p className="stamp mt-1 whitespace-normal">
                Also{" "}
                {o.revenue
                  .slice(1)
                  .map((r) => fmtValue(r.amount, "money", r.currency))
                  .join(" · ")}
              </p>
            )}
          </div>
          <AreaChart
            points={o.revenueByMonth}
            unit="month"
            fmt="money"
            currency={o.revenueCurrency}
            label={`Payments received per month in ${o.revenueCurrency}`}
            height={150}
          />
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">New certification cycles</h2>
            <span className="stamp">Per month</span>
          </div>
          <ColumnChart points={o.cyclesByMonth} unit="month" label="New certification cycles per month" />
        </section>

        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">New tenants</h2>
            <span className="stamp">Sign-ups per month</span>
          </div>
          <ColumnChart points={o.bodiesByMonth} unit="month" label="New tenants per month" />
        </section>

        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">Where cycles stand</h2>
            <span className="stamp">All tenants</span>
          </div>
          {o.states.length === 0 ? (
            <Empty>No certification cycles yet.</Empty>
          ) : (
            <ShareBars
              rows={o.states.slice(0, 7).map((s) => ({ key: s.state, label: STATES[s.state as State] ?? s.state, value: s.count }))}
            />
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">Busiest tenants</h2>
            <span className="stamp">Actions, last 30 days</span>
          </div>
          {o.busiest.length === 0 ? (
            <Empty>No activity in the last 30 days.</Empty>
          ) : (
            <ShareBars
              rows={o.busiest.map((b) => ({ key: b.id, label: b.tradingName || b.slug, value: b.events, href: `/platform/tenants/${b.id}` }))}
            />
          )}
        </section>

        <section className="reveal panel">
          <div className="panel-head flex-wrap gap-y-2">
            <h2 className="panel-title">Newest tenants</h2>
            <Link href="/platform/tenants" className="btn btn-sm btn-quiet">
              All tenants
              <ArrowRight size={14} aria-hidden />
            </Link>
          </div>
          <ul className="divide-y divide-outline-variant">
            {o.recent.map((b) => (
              <li key={b.id}>
                <Link href={`/platform/tenants/${b.id}`} className="work-row">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{b.tradingName || b.slug}</span>
                    <span className="stamp">
                      /{b.slug}
                      {b.country && ` · ${b.country}`}
                    </span>
                  </span>
                  {b.suspendedAt && <Tag pen="red">Suspended</Tag>}
                  <span className="num stamp">{fmtDateIn(b.createdAt, zone)}</span>
                  <ArrowRight size={16} className="work-arrow shrink-0 text-primary" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
