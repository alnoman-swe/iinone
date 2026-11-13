import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PlatformService } from "api/platform/platform.service";
import { Sparkline } from "@/components/platform/Charts";
import { Empty, PageHeader, Tag, fmtDateIn } from "@/components/ui";
import { MagnifyingGlass } from "@/components/icons";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Tenants" };

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { zone } = await currentActor();
  const rows = await api<Data<PlatformService["bodies"]>>(`/platform/bodies?q=${encodeURIComponent(q)}`);
  const suspended = rows.filter((r) => r.suspendedAt).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform console"
        title="Tenants"
        lead={`${rows.length} certification bod${rows.length === 1 ? "y" : "ies"}${q ? ` matching “${q}”` : ""}${suspended ? `, ${suspended} suspended` : ""}.`}
      />

      <form className="flex max-w-md items-center gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          Search tenants
        </label>
        <div className="relative flex-1">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input id="q" name="q" defaultValue={q} className="input pl-9" placeholder="Name, web address, email or country" />
        </div>
        <button className="btn" type="submit">
          Search
        </button>
      </form>

      <section className="reveal panel overflow-hidden">
        {rows.length === 0 ? (
          <Empty>No tenant matches that search.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Tenant</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="text-right">Staff</th>
                  <th scope="col" className="text-right">Clients</th>
                  <th scope="col" className="text-right">Cycles</th>
                  <th scope="col" className="text-right">Certificates</th>
                  <th scope="col">Last 14 days</th>
                  <th scope="col">Last active</th>
                  <th scope="col">Joined</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/platform/tenants/${b.id}`} className="font-semibold text-ink hover:underline">
                        {b.tradingName || b.slug}
                      </Link>
                      <div className="stamp">
                        /{b.slug}
                        {b.country && ` · ${b.country}`} · {b.baseCurrency}
                      </div>
                    </td>
                    <td>{b.suspendedAt ? <Tag pen="red">Suspended</Tag> : <Tag pen="green">Active</Tag>}</td>
                    <td className="num text-right">{b._count.users}</td>
                    <td className="num text-right">{b._count.organizations}</td>
                    <td className="num text-right">{b._count.cycles}</td>
                    <td className="num text-right">{b._count.certificates}</td>
                    <td>
                      <Sparkline values={b.spark} />
                    </td>
                    <td className="num whitespace-nowrap text-muted">{fmtDateIn(b.lastActive, zone)}</td>
                    <td className="num whitespace-nowrap text-muted">{fmtDateIn(b.createdAt, zone)}</td>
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
