import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PlatformService } from "api/platform/platform.service";
import { ROLES, parseRoles } from "@iinone/core/domain";
import { UserControls } from "@/components/platform/AccountControls";
import { Empty, PageHeader, Tag, fmtDateTime } from "@/components/ui";
import { MagnifyingGlass } from "@/components/icons";
import { currentActor } from "@/lib/session";

export const metadata = { title: "People" };

export default async function PlatformUsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { zone } = await currentActor();
  const rows = await api<Data<PlatformService["users"]>>(`/platform/users?q=${encodeURIComponent(q)}`);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform console"
        title="People"
        lead="Everyone with a sign-in, across every tenant."
      />

      <form className="flex max-w-md items-center gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          Search people
        </label>
        <div className="relative flex-1">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input id="q" name="q" defaultValue={q} className="input pl-9" placeholder="Name, email or tenant" />
        </div>
        <button className="btn" type="submit">
          Search
        </button>
      </form>

      <section className="reveal panel overflow-hidden">
        {rows.length === 0 ? (
          <Empty>Nobody matches that search.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Tenant</th>
                  <th scope="col">Roles</th>
                  <th scope="col">Last sign-in</th>
                  <th scope="col" className="text-right">
                    Account
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="font-semibold text-ink">{u.name}</div>
                      <div className="stamp">{u.email}</div>
                    </td>
                    <td>
                      <Link href={`/platform/tenants/${u.body.id}`} className="font-medium text-ink hover:underline">
                        {u.body.tradingName || u.body.slug}
                      </Link>
                      {u.body.suspendedAt && (
                        <span className="ml-2">
                          <Tag pen="red">Suspended</Tag>
                        </span>
                      )}
                    </td>
                    <td className="max-w-xs text-xs text-muted">
                      {parseRoles(u.roles)
                        .map((r) => ROLES[r])
                        .join(" · ") || "No role"}
                    </td>
                    <td className="num whitespace-nowrap text-muted">{u.sessions[0] ? fmtDateTime(u.sessions[0].createdAt, zone) : "—"}</td>
                    <td>
                      {/* The API refuses operators and suspended bodies anyway; hiding the button saves the round trip. */}
                      <UserControls id={u.id} name={u.name} canImpersonate={!u.body.suspendedAt} />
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
