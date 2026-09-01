import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";

import { requireClientCycle } from "@/lib/portal-server";
import { clientTodos, sitesLocked } from "@/lib/portal";
import { APPLICATION_KEY } from "@/lib/workflow";
import { AUDIT_TYPES, MAIN_PATH, SCHEME_NAMES, STATES, TEAM_ROLES } from "@/lib/domain";
import { Empty, fmtDate, Tag } from "@/components/ui";
import { ContactForm, FindingResponse, ProposalDecision, SiteEditor } from "@/components/PortalForms";

export default async function PortalCyclePage({ params }: PageProps<"/portal/[cycleId]">) {
  const { cycleId } = await params;

  // requireClientCycle throws on a foreign or unknown id; a client should see a
  // plain 404 for both, never a stack trace and never a hint that it exists.
  const loaded = await requireClientCycle(cycleId).catch(() => null);
  if (!loaded) notFound();
  const { cycle } = loaded;

  const todos = clientTodos(cycle);
  const schemes = (JSON.parse(cycle.schemes) as { standard: string }[]).map(
    (s) => SCHEME_NAMES[s.standard] ?? s.standard,
  );
  const step = MAIN_PATH.indexOf(cycle.state as (typeof MAIN_PATH)[number]);
  const percent = step < 0 ? 100 : Math.round(((step + 1) / MAIN_PATH.length) * 100);

  const application = cycle.forms.find((f) => f.templateKey === APPLICATION_KEY);
  const liveProposal = cycle.proposals.find((p) => p.status === "SENT");
  const decided = cycle.proposals.find((p) => p.status === "ACCEPTED" || p.status === "DECLINED");
  const findings = cycle.auditEvents.flatMap((a) => a.findings);
  const locked = sitesLocked(cycle.aprs)
    ? "Your audit programme has been approved, so site details are now fixed. Contact us to change them."
    : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/portal" className="btn-text text-xs">
          <ArrowLeft size={13} aria-hidden /> All certifications
        </Link>
      </div>

      <header className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{cycle.organization.name}</p>
            <h1 className="panel-title mt-0.5 text-lg">{schemes.join(" · ") || "Certification"}</h1>
            <span className="num text-xs text-muted">{cycle.reference}</span>
          </div>
          <Tag pen={cycle.certificate?.status === "ACTIVE" ? "green" : "blue"}>
            {STATES[cycle.state as keyof typeof STATES] ?? cycle.state}
          </Tag>
        </div>
        <div className="panel-body">
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-low"
            role="img"
            aria-label={`Progress: ${percent}%`}
          >
            <i className="block h-full rounded-full bg-pen-blue" style={{ width: `${percent}%` }} />
          </div>
          {cycle.scopeStatement && (
            <div className="mt-4">
              <p className="eyebrow mb-1">Scope</p>
              <p className="text-sm leading-relaxed">{cycle.scopeStatement}</p>
            </div>
          )}
        </div>
      </header>

      {todos.length > 0 && (
        <section className="panel border-l-4 border-l-pen-amber">
          <div className="panel-head">
            <h2 className="panel-title">What we need from you</h2>
          </div>
          <ul className="panel-body space-y-1.5 text-sm">
            {todos.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}

      {/* ------------------------------------------------------- application */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Application</h2>
          {application?.submittedAt ? (
            <Tag pen="green">Submitted {fmtDate(application.submittedAt)}</Tag>
          ) : (
            <Tag pen="amber">Not submitted</Tag>
          )}
        </div>
        <div className="panel-body">
          {cycle.state === "LEAD" ? (
            <p className="text-sm text-muted">
              We are preparing your file. Your application form will appear here once it is open.
            </p>
          ) : (
            <>
              <p className="text-sm text-muted">
                {application?.submittedAt
                  ? "Your application is with our review team. You can still read what you sent."
                  : "Tell us about your organisation so we can size and plan your audit."}
              </p>
              <Link href={`/portal/${cycle.id}/application`} className="btn btn-sm mt-3">
                {application?.submittedAt ? "View application" : "Continue application"}
              </Link>
            </>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------- proposal */}
      {(liveProposal || decided) && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Proposal</h2>
            {decided && <Tag pen={decided.status === "ACCEPTED" ? "green" : "red"}>{decided.status}</Tag>}
          </div>
          {liveProposal ? (
            <ProposalDecision
              proposal={{
                id: liveProposal.id,
                version: liveProposal.version,
                total: liveProposal.total,
                currency: liveProposal.currency,
                validUntil: liveProposal.validUntil?.toISOString() ?? null,
              }}
            />
          ) : (
            <p className="panel-body text-sm text-muted">
              You {decided!.status === "ACCEPTED" ? "accepted" : "declined"} proposal v
              {decided!.version} on {fmtDate(decided!.decidedAt)}.
            </p>
          )}
        </section>
      )}

      {/* ------------------------------------------------------------ audits */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Audits</h2>
          <span className="stamp">{cycle.auditEvents.length} planned or completed</span>
        </div>
        {cycle.auditEvents.length === 0 ? (
          <Empty>No audit has been scheduled yet. We will confirm dates with you.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cycle.auditEvents.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-6 py-4">
                <span className="min-w-36 text-sm font-semibold">
                  {AUDIT_TYPES[a.type as keyof typeof AUDIT_TYPES] ?? a.type}
                </span>
                <span className="num text-xs text-muted">
                  {a.plannedStart ? fmtDate(a.plannedStart) : "Dates to be confirmed"}
                  {a.plannedEnd && ` – ${fmtDate(a.plannedEnd)}`}
                </span>
                <span className="text-xs text-muted">
                  {a.team.length > 0
                    ? a.team
                        .map(
                          (t) =>
                            `${t.user.name} (${TEAM_ROLES[t.role as keyof typeof TEAM_ROLES] ?? t.role})`,
                        )
                        .join(", ")
                    : "Team not yet assigned"}
                </span>
                <span className="ml-auto">
                  <Tag pen={a.status === "COMPLETE" ? "green" : "blue"}>{a.status}</Tag>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------------------------------------------------- findings */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Findings</h2>
          <span className="stamp">
            {findings.filter((f) => f.status === "OPEN").length} awaiting your response
          </span>
        </div>
        {findings.length === 0 ? (
          <Empty>No findings have been raised against your management system.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {findings.map((f) => (
              <FindingResponse
                key={f.id}
                finding={{
                  id: f.id,
                  reference: f.reference,
                  clause: f.clause,
                  type: f.type,
                  status: f.status,
                  description: f.description,
                  correction: f.correction,
                  rootCause: f.rootCause,
                  correctiveAction: f.correctiveAction,
                  dueDate: f.dueDate?.toISOString() ?? null,
                }}
              />
            ))}
          </ul>
        )}
      </section>

      {/* ------------------------------------------------- certificate & docs */}
      {cycle.certificate && (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Certificate</h2>
            <Tag pen={cycle.certificate.status === "ACTIVE" ? "green" : "red"}>
              {cycle.certificate.status}
            </Tag>
          </div>
          <div className="panel-body grid gap-4 sm:grid-cols-3">
            <div>
              <p className="eyebrow mb-1">Number</p>
              <p className="num text-sm">{cycle.certificate.number}</p>
            </div>
            <div>
              <p className="eyebrow mb-1">Issued</p>
              <p className="text-sm">{fmtDate(cycle.certificate.issueDate)}</p>
            </div>
            <div>
              <p className="eyebrow mb-1">Valid until</p>
              <p className="text-sm">{fmtDate(cycle.certificate.expiryDate)}</p>
            </div>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Documents</h2>
        </div>
        {cycle.documents.length === 0 ? (
          <Empty>Issued documents will be listed here.</Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {cycle.documents.map((d) => (
              <li key={d.id} className="flex items-baseline gap-3 px-6 py-3">
                <Download size={14} className="text-faint" aria-hidden />
                <span className="flex-1 text-sm">{d.title}</span>
                <span className="stamp">v{d.version}</span>
                <span className="num text-xs text-muted">{fmtDate(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ------------------------------------------------------- your details */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Sites</h2>
          <span className="stamp">
            {cycle.organization.sites.reduce((n, s) => n + s.employees, 0)} employees
          </span>
        </div>
        <SiteEditor
          locked={locked}
          sites={cycle.organization.sites.map((s) => ({
            id: s.id,
            name: s.name,
            address: s.address,
            employees: s.employees,
            processes: s.processes,
            isHeadOffice: s.isHeadOffice,
          }))}
        />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Your contact details</h2>
        </div>
        <ContactForm organization={cycle.organization} />
      </section>
    </div>
  );
}
