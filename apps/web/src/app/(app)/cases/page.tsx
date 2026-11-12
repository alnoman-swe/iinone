import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { CasesService } from "api/cases/cases.service";
import type { CyclesService } from "api/cycles/cycles.service";
import { CASE_KINDS, CASE_OUTCOMES, CASE_STATES } from "@iinone/core/cases";
import { createCase } from "@/app/case-actions";
import { NewCaseForm } from "@/components/CaseForms";
import { Empty, fmtDate, PageHeader, Stat, StatRow, Tag, type Pen } from "@/components/ui";

export const metadata = { title: "Appeals and complaints" };

const CASE_PEN: Record<string, Pen> = { RECEIVED: "amber", INVESTIGATING: "blue", DECIDED: "blue", CLOSED: "muted" };

const FILTERS = [
  { label: "Open", status: "OPEN" },
  { label: "Awaiting validation", status: "RECEIVED" },
  { label: "Closed", status: "CLOSED" },
  { label: "All", status: "" },
];

/**
 * The register ISO 17021-1 §9.7.4 b) and §9.8.6 b) ask for: every appeal and
 * complaint, tracked from receipt to a formal close.
 */
export default async function CasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "OPEN";
  const kind = typeof sp.kind === "string" ? sp.kind : "";
  const cycleId = typeof sp.cycle === "string" ? sp.cycle : "";

  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) }).toString();
  const [cases, open, header] = await Promise.all([
    api<Data<CasesService["list"]>>(`/cases${qs ? `?${qs}` : ""}`),
    api<Data<CasesService["list"]>>("/cases?status=OPEN"),
    cycleId ? api<Data<CyclesService["header"]>>(`/cycles/${cycleId}/header`).catch(() => null) : null,
  ]);
  const appeals = open.filter((c) => c.kind === "APPEAL").length;
  const waiting = open.filter((c) => c.status === "RECEIVED").length;
  const href = (s: string, k = kind) => {
    const q = new URLSearchParams({ ...(s ? { status: s } : { status: "" }), ...(k ? { kind: k } : {}) }).toString();
    return `/cases?${q}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="ISO 17021-1 §9.7 and §9.8"
        title="Appeals and complaints"
        lead="Every appeal against a decision and every complaint, from anyone, recorded here. Each is acknowledged, handled and decided by people not involved in its subject, and closed with a formal notice."
      />

      <StatRow>
        <Stat label="Open" value={String(open.length)} note="Not yet formally closed" />
        <Stat label="Open appeals" value={String(appeals)} note="Hold the decision on their certification" tone={appeals > 0 ? "alert" : undefined} />
        <Stat label="Awaiting validation" value={String(waiting)} note="Need a handler assigned" tone={waiting > 0 ? "alert" : undefined} />
      </StatRow>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Record an appeal or complaint</h2>
          <span className="stamp">Received by phone, email or in person</span>
        </div>
        <NewCaseForm
          action={createCase}
          cycle={header ? { id: header.id, label: `${header.reference} · ${header.organization.name}` } : null}
        />
      </section>

      <section className="panel">
        <div className="panel-head flex-wrap gap-2">
          <h2 className="panel-title">Register</h2>
          <nav className="flex flex-wrap gap-1" aria-label="Filter">
            {FILTERS.map((f) => (
              <Link key={f.label} href={href(f.status)} className={`btn btn-sm ${status === f.status ? "" : "btn-quiet"}`}>
                {f.label}
              </Link>
            ))}
            <span className="mx-1 w-px self-stretch bg-hairline" aria-hidden />
            {[["", "Both"], ["APPEAL", "Appeals"], ["COMPLAINT", "Complaints"]].map(([k, label]) => (
              <Link key={label} href={href(status, k)} className={`btn btn-sm ${kind === k ? "" : "btn-quiet"}`}>
                {label}
              </Link>
            ))}
          </nav>
        </div>
        {cases.length === 0 ? (
          <Empty>Nothing here. Appeals and complaints raised in the portal or on your public form appear automatically.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Ref</th>
                  <th scope="col">Type</th>
                  <th scope="col">Subject</th>
                  <th scope="col">Client</th>
                  <th scope="col">Received</th>
                  <th scope="col">Handler</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td className="num whitespace-nowrap">
                      <Link href={`/cases/${c.id}`} className="font-medium hover:underline">
                        {c.reference}
                      </Link>
                    </td>
                    <td>{CASE_KINDS[c.kind as keyof typeof CASE_KINDS] ?? c.kind}</td>
                    <td className="max-w-sm">{c.subject}</td>
                    <td>{c.organization?.name ?? <span className="text-faint">Not linked</span>}</td>
                    <td className="num whitespace-nowrap">{fmtDate(c.receivedAt)}</td>
                    <td>{c.handler?.name ?? <span className="text-faint">—</span>}</td>
                    <td className="whitespace-nowrap">
                      <Tag pen={CASE_PEN[c.status] ?? "muted"}>{CASE_STATES[c.status as keyof typeof CASE_STATES] ?? c.status}</Tag>
                      {c.outcome && (
                        <span className="stamp ml-2">{CASE_OUTCOMES[c.outcome as keyof typeof CASE_OUTCOMES]}</span>
                      )}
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
