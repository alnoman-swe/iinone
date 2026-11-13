import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { computeFees } from "@iinone/core/manday/fees";
import type { Derivation as D } from "@iinone/core/manday/types";
import { PROPOSAL_STATUSES, SCHEME_NAMES } from "@iinone/core/domain";
import { Derivation } from "@/components/Derivation";
import { Letterhead } from "@/components/Letterhead";
import { ProposalActions } from "@/components/ProposalActions";
import { Empty, fmtDate, fmtDateTime, fmtMoney, STATUS_PEN, Tag, fmtDateIn } from "@/components/ui";
import { currentActor } from "@/lib/session";

export const metadata = { title: "Proposal" };

export default async function ProposalPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const { zone } = await currentActor();
  const { issuer, cycle } = await api<Data<CyclesService["proposal"]>>(`/cycles/${id}/proposal`);

  const proposal = cycle.proposals[0];
  const apr = proposal?.apr ?? cycle.aprs[0];

  if (!apr) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Proposal</h2>
        </div>
        <Empty>
          Approve an audit programme first. The proposal is generated from it, so its figures can
          never drift from the calculation behind them.
        </Empty>
      </section>
    );
  }

  const derivation: D = JSON.parse(apr.derivation);
  const fees = computeFees(derivation, JSON.parse(apr.feeInput));
  const schemes: { scheme: string }[] = JSON.parse(cycle.schemes || "[]");

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {proposal ? (
            <>
              <Tag pen={STATUS_PEN[proposal.status] ?? "muted"}>
                v{proposal.version} · {PROPOSAL_STATUSES[proposal.status as keyof typeof PROPOSAL_STATUSES] ?? proposal.status}
              </Tag>
              <span className="stamp">
                Built from APR v{apr.version} · valid to {fmtDate(proposal.validUntil)}
              </span>
            </>
          ) : (
            <span className="stamp">No proposal drafted yet</span>
          )}
        </div>
        <ProposalActions cycleId={cycle.id} proposal={proposal ? { id: proposal.id, status: proposal.status } : null} />
      </div>

      {/* The document itself. Printing this page prints exactly what is on screen. */}
      <article className="panel mx-auto max-w-[860px] px-10 py-10">
        <header className="flex items-start justify-between border-b-2 border-ink pb-5">
          <Letterhead issuer={issuer} />
          <div className="text-right">
            <div className="eyebrow">Proposal</div>
            <div className="num text-sm">
              {cycle.reference}
              {proposal ? ` · v${proposal.version}` : ""}
            </div>
            <div className="stamp mt-1">{fmtDateIn(proposal?.createdAt ?? new Date(), zone)}</div>
          </div>
        </header>

        <section className="mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <div className="eyebrow mb-1.5">Prepared for</div>
            <p className="text-base font-medium">{cycle.organization.name}</p>
            <p className="mt-0.5 whitespace-pre-line text-sm text-muted">
              {cycle.organization.address}
              {cycle.organization.country ? `\n${cycle.organization.country}` : ""}
            </p>
            {cycle.organization.contactName && (
              <p className="mt-2 text-sm">
                Attn: {cycle.organization.contactName}
                <br />
                <span className="text-muted">{cycle.organization.contactEmail}</span>
              </p>
            )}
          </div>
          <div>
            <div className="eyebrow mb-1.5">Certification sought</div>
            <ul className="space-y-1 text-sm">
              {schemes.map((s) => (
                <li key={s.scheme} className="flex justify-between border-b border-outline-variant pb-1">
                  <span>{SCHEME_NAMES[s.scheme] ?? s.scheme}</span>
                  <span className="num text-muted">3-year cycle</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mt-6">
          <div className="eyebrow mb-1.5">Scope of certification</div>
          <p className="text-sm leading-relaxed">{cycle.scopeStatement || "To be confirmed."}</p>
        </section>

        <section className="mt-6">
          <div className="eyebrow mb-2">Audit programme</div>
          <table className="data overflow-hidden rounded-2xl bg-surface-container-low">
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Activity</th>
                <th scope="col" className="text-right">Audit days</th>
                <th scope="col" className="text-right">Fee</th>
              </tr>
            </thead>
            <tbody>
              {fees.years.map((y, i) => (
                <tr key={i}>
                  <td>{y.year}</td>
                  <td className="font-sans">{y.label}</td>
                  <td className="text-right">{y.mandays.toFixed(1)}</td>
                  <td className="text-right">{fmtMoney(y.total, fees.currency)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} className="font-sans font-medium">
                  Total over the three-year cycle
                </td>
                <td className="text-right text-base font-medium">
                  {fmtMoney(fees.total, fees.currency)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="help mt-2">
            Fees are exclusive of tax. Travel and subsistence are charged at cost where they exceed
            the allowance shown. Durations follow the IAF mandatory documents and may be revised if
            the information supplied in the application changes.
          </p>
        </section>

        <section className="mt-6">
          <div className="eyebrow mb-2">Basis of calculation</div>
          <p className="help mb-2">
            The audit duration was derived as follows. Each line cites the rule that produced it.
          </p>
          <div className="overflow-hidden rounded-2xl bg-surface-container-low">
            <Derivation derivation={derivation} dense />
          </div>
        </section>

        <section className="mt-8 grid gap-8 border-t border-outline-variant pt-6 sm:grid-cols-2">
          <div>
            <div className="eyebrow mb-6">For and on behalf of {issuer.name}</div>
            <div className="border-b border-ink" />
            <div className="stamp mt-1">Signature and date</div>
          </div>
          <div>
            <div className="eyebrow mb-6">Accepted for {cycle.organization.name}</div>
            {proposal?.signature ? (
              <>
                {/* A data URL the client drew; next/image adds nothing for an inline PNG. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={proposal.signature} alt={`Signature of ${proposal.signerName}`} className="-mt-4 h-16 w-auto" />
                <div className="border-b border-ink" />
                <div className="mt-1 text-sm">
                  {proposal.signerName}
                  {proposal.signerTitle && <span className="text-muted">, {proposal.signerTitle}</span>}
                </div>
                <div className="stamp mt-0.5">
                  Signed electronically {fmtDateTime(proposal.decidedAt, zone)}
                  {proposal.signerIp && ` · from ${proposal.signerIp}`}
                </div>
              </>
            ) : (
              <>
                <div className="border-b border-ink" />
                <div className="stamp mt-1">Signature, name, position and date</div>
              </>
            )}
          </div>
        </section>
      </article>
    </div>
  );
}
