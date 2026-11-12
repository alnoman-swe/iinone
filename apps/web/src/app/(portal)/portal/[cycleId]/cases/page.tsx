import { notFound } from "next/navigation";
import { api, type Data } from "@/lib/api";
import type { CasesService } from "api/cases/cases.service";
import { requireClientCycle } from "@/lib/portal-server";
import { CASE_KINDS, CASE_OUTCOMES, CASE_STATES } from "@iinone/core/cases";
import { PortalCaseForm } from "@/components/PortalCaseForm";
import { Empty, fmtDate, Tag } from "@/components/ui";

export const metadata = { title: "Appeals and complaints" };

/**
 * The client's right to appeal and complain (ISO 17021-1 §9.7, §9.8), and
 * where they follow what happened. They see the status, the decision and its
 * reasons; never the internal investigation notes.
 */
export default async function PortalCases({ params }: { params: Promise<{ cycleId: string }> }) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const cases = await api<Data<CasesService["portalList"]>>(`/portal/cycles/${cycleId}/cases`);

  return (
    <div className="space-y-4">
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Appeals and complaints</h2>
          <span className="stamp">Handled by people not involved in the matter</span>
        </div>
        <p className="px-6 pt-4 text-sm leading-relaxed text-muted">
          You may appeal any decision we make about your certification, or complain about our work. We acknowledge
          every one, keep you informed, and give you a decision with its reasons. It is handled by someone who was not
          involved, and raising it will never count against you.
        </p>
        <PortalCaseForm cycleId={cycleId} />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">What you have raised</h2>
        </div>
        {cases.length === 0 ? (
          <Empty>Nothing raised on this certification.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cases.map((c) => (
              <li key={c.id} className="space-y-2 px-6 py-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="num text-sm font-semibold">{c.reference}</span>
                  <span className="text-sm text-muted">{CASE_KINDS[c.kind as keyof typeof CASE_KINDS]}</span>
                  <span className="text-sm">{c.subject}</span>
                  <span className="ml-auto">
                    <Tag pen={c.status === "CLOSED" ? "muted" : "blue"}>{CASE_STATES[c.status as keyof typeof CASE_STATES]}</Tag>
                  </span>
                </div>
                <p className="stamp">
                  Received {fmtDate(c.receivedAt)}
                  {c.decidedAt && ` · decided ${fmtDate(c.decidedAt)}`}
                  {c.closedAt && ` · closed ${fmtDate(c.closedAt)}`}
                </p>
                {c.decision && (
                  <div className="border-l-2 border-outline-variant pl-3 text-sm">
                    <p className="eyebrow mb-1">
                      Our decision{c.outcome ? `: ${CASE_OUTCOMES[c.outcome as keyof typeof CASE_OUTCOMES]}` : ""}
                    </p>
                    <p className="whitespace-pre-wrap leading-relaxed">{c.decision}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
