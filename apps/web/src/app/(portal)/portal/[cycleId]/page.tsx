import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { PortalService } from "api/portal/portal.service";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  Buildings,
  CaretDown,
  CalendarDots,
  Certificate,
  ClipboardText,
  Flag,
  type Icon,
} from "@/components/icons";

import { requireClientCycle } from "@/lib/portal-server";
import { clientTodos } from "@iinone/core/portal";
import { reachedAt } from "@iinone/core/workflow";
import { whatsComing } from "@iinone/core/audit-reminders";
import { fmtDate, fmtDateTime, fmtDay, fmtMoney } from "@/components/ui";
import { Journey, JourneyMeter } from "@/components/Journey";
import { ProposalDecision } from "@/components/PortalForms";
import { WhatsComing } from "@/components/WhatsComing";
import { todayIn } from "@iinone/core/timezone";

export const metadata = { title: "Overview" };

/** Where am I, what happens next, and what is waiting on me. Nothing else. */
export default async function PortalOverview({ params }: PageProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle, actor } = loaded;

  const reached = reachedAt(
    await api<Data<PortalService["milestones"]>>(`/portal/cycles/${cycleId}/milestones`),
  );
  const todos = clientTodos(cycle);
  const liveProposal = cycle.proposals.find((p) => p.status === "SENT");
  const signed = cycle.proposals.find((p) => p.status === "ACCEPTED" && p.signature);
  const openFindings = cycle.auditEvents.flatMap((a) => a.findings).filter((f) => f.status === "OPEN");
  const coming = whatsComing(cycle, todayIn(actor.bodyZone));
  const nextAudit = coming.find((i) => i.type !== "EXPIRY");
  const nextBooked = nextAudit?.visit?.plannedStart;

  const sites = cycle.organization.sites.filter((s) => !s.temporary);
  const facts: { icon: Icon; label: string; value: string | number; note: string; alert?: boolean }[] = [
    {
      icon: Certificate,
      label: "Certificate",
      value: cycle.certificate?.status === "ACTIVE" ? "Live" : "Not yet issued",
      note: cycle.certificate
        ? `Expires ${fmtDate(cycle.certificate.expiryDate)}`
        : "Issued after the certification decision",
    },
    {
      icon: CalendarDots,
      label: "Next audit",
      value: nextBooked
        ? fmtDay(nextBooked, false)
        : nextAudit?.dueDate
          ? `By ${fmtDay(nextAudit.dueDate, false)}`
          : "Not scheduled",
      note: nextAudit ? nextAudit.label : "We agree dates with you first",
    },
    {
      icon: Flag,
      label: "Open findings",
      value: openFindings.length,
      note: openFindings.length ? "Awaiting your response" : "Nothing outstanding",
      alert: openFindings.length > 0,
    },
    {
      icon: Buildings,
      label: "Sites in scope",
      value: sites.length,
      note: `${cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees`,
    },
  ];

  return (
    <div className="rise space-y-5">
      <section className="panel">
        <div className="px-5 pb-5 pt-6 sm:px-8">
          <JourneyMeter state={cycle.state} />
          <details className="group mt-4">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">See every stage</span>
              <span className="hidden group-open:inline">Hide stages</span>
              <CaretDown size={14} aria-hidden className="transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 border-t border-outline-variant pt-5">
              <Journey state={cycle.state} reached={reached} zone={actor.zone} />
            </div>
          </details>
        </div>
        {/* Hairline grid: the 1px gap shows the rule colour behind the cells. */}
        <dl className="grid grid-cols-2 gap-px border-t border-outline-variant bg-outline-variant lg:grid-cols-4">
          {facts.map(({ icon: Icon, label, value, note, alert }) => (
            <div key={label} className="fact bg-surface-container-low">
              <dt className="fact-label">
                <Icon size={14} aria-hidden />
                {label}
              </dt>
              <dd className={`num mt-1.5 text-lg font-semibold ${alert ? "text-error" : "text-ink"}`}>{value}</dd>
              <p className="mt-0.5 text-xs text-muted">{note}</p>
            </div>
          ))}
        </dl>
      </section>

      {todos.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">What we need from you</h2>
            <span className="portal-count">{todos.length}</span>
          </div>
          <ul className="space-y-2 px-4 pb-4">
            {todos.map((t) => (
              <li key={t.label}>
                <Link
                  href={`/portal/${cycle.id}/${t.section}`}
                  className="group flex items-center gap-4 rounded-xl border border-outline-variant px-4 py-3 transition-colors hover:border-pen-amber/40 hover:bg-wash-amber/40"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-wash-amber text-pen-amber">
                    <ClipboardText size={17} aria-hidden />
                  </span>
                  <span className="flex-1 text-sm font-medium">{t.label}</span>
                  <span className="flex items-center gap-1 text-sm font-semibold text-primary">
                    {t.cta}
                    <ArrowRight size={14} aria-hidden className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {liveProposal && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Your proposal</h2>
            <span className="stamp">Awaiting your decision</span>
          </div>
          <ProposalDecision
            proposal={{
              id: liveProposal.id,
              version: liveProposal.version,
              total: liveProposal.total,
              currency: liveProposal.currency,
              validUntil: liveProposal.validUntil?.toISOString() ?? null,
            }}
            organizationName={cycle.organization.name}
          />
        </section>
      )}

      {!liveProposal && signed && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Your signed acceptance</h2>
            <span className="stamp">Proposal v{signed.version}</span>
          </div>
          <div className="panel-body flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={signed.signature}
                alt={`Signature of ${signed.signerName}`}
                className="h-14 w-auto rounded-md bg-white px-2"
              />
              <p className="mt-1 text-sm">
                {signed.signerName}
                {signed.signerTitle && <span className="text-muted">, {signed.signerTitle}</span>}
              </p>
            </div>
            <p className="text-xs text-muted">
              Signed electronically {fmtDateTime(signed.decidedAt, actor.zone)}
              <br />
              {fmtMoney(signed.total, signed.currency)}
            </p>
          </div>
        </section>
      )}

      <WhatsComing items={coming} now={todayIn(actor.bodyZone)} />

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Scope</h2>
        </div>
        <div className="panel-body space-y-4">
          <p className="text-sm leading-relaxed">
            {cycle.scopeStatement || (
              <span className="text-faint">Your scope statement is drafted with you during application review.</span>
            )}
          </p>
          {cycle.decisionDate && (
            <dl className="flex flex-wrap gap-x-10 gap-y-3 border-t border-outline-variant pt-4 text-sm">
              <div>
                <dt className="text-xs text-muted">Certified since</dt>
                <dd className="mt-0.5 font-medium">{fmtDate(cycle.decisionDate)}</dd>
              </div>
              {cycle.expiryDate && (
                <div>
                  <dt className="text-xs text-muted">Valid until</dt>
                  <dd className="mt-0.5 font-medium">{fmtDate(cycle.expiryDate)}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </section>
    </div>
  );
}
