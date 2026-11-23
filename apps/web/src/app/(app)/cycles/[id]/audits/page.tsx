import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { CyclesService } from "api/cycles/cycles.service";
import { completeness, type FormSchema } from "@iinone/core/forms";
import { currentActor } from "@/lib/session";
import { AUDIT_STATUSES, AUDIT_TYPES, FINDING_TYPES, PLAN_STATUSES, TEAM_ROLES } from "@iinone/core/domain";
import { AUDIT_PLAN_KEY, impartialityBlock, planBlock, planStatus } from "@iinone/core/workflow";
import { PlanAgreementForm } from "@/components/PlanAgreementForm";
import { addFinding, assignTeamMember, completeAudit, removeTeamMember } from "@/app/actions";
import { AuditActions } from "@/components/AuditActions";
import { AuditDays } from "@/components/AuditDays";
import { FindingRow } from "@/components/FindingRow";
import { Callout, Empty, fmtDay, Hint, STATUS_PEN, Tag, fmtDateIn } from "@/components/ui";
import { ActionForm, Submit } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { todayIn } from "@iinone/core/timezone";
import { COVERING_ROLES, parseIafCodes, uncovered } from "@iinone/core/competence";
import { SCHEME_NAMES } from "@iinone/core/domain";

export const metadata = { title: "Audits" };

export default async function AuditsPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [{ cycle, auditors, reportTemplates }, actor] = await Promise.all([
    api<Data<CyclesService["audits"]>>(`/cycles/${id}/audits`),
    currentActor(),
  ]);
  const today = todayIn(actor.bodyZone);
  const reportOf = (templateKey: string, eventId: string) =>
    cycle.forms.find((f) => f.templateKey === templateKey && f.scope === eventId);

  const conflict = impartialityBlock({ cycle, actor }, "TECHNICAL");
  const siteName = new Map(cycle.organization.sites.map((s) => [s.id, s.name]));
  const multiSite = cycle.organization.sites.filter((s) => !s.temporary).length > 1;
  // The standards a team leader or auditor on this cycle must be competent in (ISO 17021-1 §7.1).
  const needed = (JSON.parse(cycle.schemes || "[]") as { scheme: string }[]).map((s) => s.scheme);
  // The client's IAF sectors, which the team as a whole must cover (IAF MD 2).
  const codes = parseIafCodes(cycle.organization.iafCodes);
  const allocsOf = new Map(auditors.map((u) => [u.id, u.allocations]));
  const teamGaps = (team: { userId: string; role: string }[]) =>
    uncovered(needed, codes, team.filter((m) => COVERING_ROLES.includes(m.role)).flatMap((m) => allocsOf.get(m.userId) ?? []), "AUDIT");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-muted">
          Findings raised here drive the gates on this cycle. A major non-conformity blocks the
          certification decision until it is closed.
        </p>
        <AuditActions cycleId={cycle.id} existing={cycle.auditEvents.map((a) => a.type)} />
      </div>

      {conflict && (
        <Callout tone="warn">
          You are on the audit team for this cycle, so you cannot carry out its technical review or
          certification decision.
        </Callout>
      )}

      {cycle.auditEvents.length === 0 && (
        <section className="panel">
          <Empty>No audits planned. Plan Stage 1 once the contract is signed.</Empty>
        </section>
      )}

      {cycle.auditEvents.map((event) => (
        <section key={event.id} className="panel">
          <div className="panel-head">
            <h2 className="flex items-baseline gap-2.5">
              <span className="text-base font-medium">
                {AUDIT_TYPES[event.type as keyof typeof AUDIT_TYPES] ?? event.type}
              </span>
              <Tag pen={STATUS_PEN[event.status] ?? "muted"}>
                {AUDIT_STATUSES[event.status as keyof typeof AUDIT_STATUSES] ?? event.status}
              </Tag>
            </h2>
            <span className="stamp">
              {event.mandays} mandays · {fmtDay(event.actualStart ?? event.plannedStart, false)}
            </span>
          </div>

          {multiSite && (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-outline-variant px-4 py-2">
              <span className="eyebrow">
                Sites sampled
                <Hint text="A multi-site visit audits a sample of the sites rather than every one, under IAF MD 1. These are the sites this visit covers." />
              </span>
              <span className="text-sm">
                {event.sampledSiteIds
                  .split(",")
                  .filter(Boolean)
                  .map((sid) => siteName.get(sid) ?? sid)
                  .join(", ") || "—"}
              </span>
              <span className="stamp">IAF MD 1 §9.1.2</span>
            </div>
          )}

          <AuditDays
            eventId={event.id}
            planned={event.mandays}
            locked={event.status === "COMPLETE"}
            sites={cycle.organization.sites.map((x) => ({ id: x.id, name: x.name }))}
            days={event.days.map((d) => ({
              id: d.id,
              date: d.date.toISOString(),
              days: d.days,
              site: d.site?.name ?? "",
              note: d.note,
            }))}
          />

          {reportTemplates.length > 0 && (
            <ul className="divide-y divide-outline-variant border-b border-outline-variant">
              {reportTemplates.map((t) => {
                const r = reportOf(t.key, event.id);
                const percent = r ? completeness(JSON.parse(t.schema) as FormSchema, JSON.parse(r.data)) : 0;
                const href = `/cycles/${cycle.id}/documents/${t.key}?visit=${event.id}`;
                return (
                  <li key={t.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                    <span className="eyebrow">{t.name}</span>
                    {r?.submittedAt ? (
                      <Tag pen="green">Submitted {fmtDateIn(r.submittedAt, actor.zone)}</Tag>
                    ) : r ? (
                      <Tag pen="amber">{percent}% drafted</Tag>
                    ) : (
                      <Tag>Not started</Tag>
                    )}
                    {event.status === "COMPLETE" && !r?.submittedAt && cycle.state === event.type && (
                      <span className="text-xs text-muted">Needed before this visit can move the cycle on.</span>
                    )}
                    <span className="ml-auto flex gap-2">
                      {r?.submittedAt && (
                        <Link href={`${href}&view=document`} className="stamp hover:text-ink">
                          Read
                        </Link>
                      )}
                      <Link href={href} className="btn btn-quiet btn-sm">
                        {r?.submittedAt ? "Open" : r ? "Continue" : t.key === AUDIT_PLAN_KEY ? "Write plan" : "Write report"}
                      </Link>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <PlanPanel event={event} zone={actor.zone} />

          <div className="grid gap-px bg-hairline md:grid-cols-2">
            <div className="bg-panel p-4">
              <div className="eyebrow mb-2">Audit team</div>
              {event.team.length === 0 ? (
                <p className="help">Nobody appointed yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {event.team.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>
                        {m.user.name}
                        <span className="ml-2 stamp">
                          {TEAM_ROLES[m.role as keyof typeof TEAM_ROLES] ?? m.role}
                        </span>
                      </span>
                      <ActionForm action={removeTeamMember.bind(null, m.id)} success="Removed from the team">
                        <ConfirmSubmit
                          message={`Remove ${m.user.name} from this audit team?`}
                          className="btn-text btn-sm"
                        >
                          Remove
                        </ConfirmSubmit>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              )}

              {codes.length > 0 && <TeamCoverage gaps={teamGaps(event.team)} codes={codes} empty={event.team.length === 0} />}

              <ActionForm
                action={assignTeamMember.bind(null, event.id)}
                success="Appointed to the team"
                className="mt-3 flex flex-wrap items-end gap-2"
              >
                <select name="userId" className="input w-auto flex-1" aria-label="Auditor">
                  {auditors.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {/* Said here rather than discovered by refusal: experts and observers need none. */}
                      {needed.every((s) => u.competences.split(",").includes(s)) ? "" : " — expert or observer only (no competence recorded)"}
                      {codes.length > 0 && uncovered(needed, codes, u.allocations, "AUDIT").length > 0 ? " — not allocated all client IAF codes" : ""}
                    </option>
                  ))}
                </select>
                <select name="role" className="input w-auto" aria-label="Team role">
                  {Object.entries(TEAM_ROLES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <Submit className="btn btn-quiet" busyText="Appointing…">
                  Appoint
                </Submit>
              </ActionForm>
            </div>

            <div className="bg-panel p-4">
              <div className="eyebrow mb-2">Conclusion</div>
              {event.status === "COMPLETE" ? (
                <>
                  <p className="text-sm leading-relaxed">{event.conclusion || "—"}</p>
                  {event.recommendation && (
                    <p className="mt-2 border-l-2 border-pen-green pl-2 text-sm text-muted">
                      {event.recommendation}
                    </p>
                  )}
                </>
              ) : planBlock(event) ? (
                <p className="help">{planBlock(event)}</p>
              ) : (
                <ActionForm action={completeAudit.bind(null, event.id)} success="Audit reported complete" className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input name="actualStart" type="date" className="input" aria-label="First day" />
                    <input name="actualEnd" type="date" className="input" aria-label="Last day" />
                  </div>
                  {event.days.length > 0 && (
                    <p className="help">Leave the dates blank to use the first and last logged audit day.</p>
                  )}
                  <textarea
                    name="conclusion"
                    className="input"
                    placeholder="What the team concluded"
                    aria-label="Conclusion"
                  />
                  <input
                    name="recommendation"
                    className="input"
                    placeholder="Recommendation"
                    aria-label="Recommendation"
                  />
                  <ConfirmSubmit
                    message="Report this audit complete? Its conclusion is then fixed on the record."
                    className=""
                  >
                    Report audit complete
                  </ConfirmSubmit>
                </ActionForm>
              )}
            </div>
          </div>

          <div className="border-t border-outline-variant">
            <div className="flex items-baseline justify-between px-6 py-3">
              <span className="eyebrow">
                Findings
                <Hint text="A major nonconformity blocks the certification decision until it is corrected and verified. A minor one needs an accepted corrective action plan." />
              </span>
              <span className="stamp">{event.findings.length} raised</span>
            </div>

            {event.findings.length === 0 ? (
              <p className="px-4 pb-3 text-sm text-muted">Nothing raised on this audit.</p>
            ) : (
              <ul className="divide-y divide-outline-variant border-t border-outline-variant">
                {event.findings.map((f) => (
                  <FindingRow
                    key={f.id}
                    finding={{
                      id: f.id,
                      reference: f.reference,
                      clause: f.clause,
                      type: f.type,
                      status: f.status,
                      description: f.description,
                      evidence: f.evidence,
                      correction: f.correction,
                      rootCause: f.rootCause,
                      correctiveAction: f.correctiveAction,
                      dueDate: f.dueDate?.toISOString() ?? null,
                      // Decided here, against the office's date, so the browser's clock never disagrees.
                      overdue: Boolean(f.dueDate && f.status !== "CLOSED" && f.dueDate < today),
                    }}
                  />
                ))}
              </ul>
            )}

            <ActionForm
              action={addFinding.bind(null, event.id)}
              success="Finding raised"
              className="grid gap-2 bg-ground p-6 sm:grid-cols-[120px_160px_1fr_auto]"
            >
              <select name="type" className="input" aria-label="Finding type">
                {Object.entries(FINDING_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input name="clause" className="input" placeholder="Clause" aria-label="Clause" />
              <input
                name="description"
                className="input"
                placeholder="What was found, and where"
                aria-label="Description"
                required
              />
              <Submit busyText="Raising…">Raise</Submit>
            </ActionForm>
          </div>
        </section>
      ))}
    </div>
  );
}

const PLAN_PEN = { NOT_NEEDED: "muted", NOT_SENT: "amber", AWAITING_CLIENT: "amber", OBJECTED: "red", AGREED: "green" } as const;

/**
 * Where this visit's audit plan stands with the client (ISO 17021-1 §9.2.3):
 * sent, agreed — or objected to, with the client's own words, which someone
 * has to act on before the audit can be reported.
 */
function PlanPanel({
  event,
  zone,
}: {
  zone: string;
  event: {
    id: string;
    type: string;
    status: string;
    planSentAt: Date | null;
    planAgreedAt: Date | null;
    planAgreedBy: string;
    planAgreement: string;
    planObjection: string;
    planObjectedAt: Date | null;
  };
}) {
  const status = planStatus(event);
  if (status === "NOT_NEEDED") return null;
  const open = event.status !== "COMPLETE";
  return (
    <div className="space-y-2 border-b border-outline-variant px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="eyebrow">Audit plan with the client</span>
        <Tag pen={PLAN_PEN[status]}>{PLAN_STATUSES[status]}</Tag>
        {event.planSentAt && <span className="stamp">Sent {fmtDateIn(event.planSentAt, zone)}</span>}
        {event.planAgreedAt && (
          <span className="stamp">
            Agreed {fmtDateIn(event.planAgreedAt, zone)} · {event.planAgreedBy}
            {event.planAgreement ? ` · ${event.planAgreement}` : ""}
          </span>
        )}
        <span className="stamp ml-auto">ISO 17021-1 §9.2.3</span>
      </div>
      {status === "NOT_SENT" && open && (
        <p className="help">
          Write the audit plan above and submit it. It goes to the client to agree before the audit, with the team named.
        </p>
      )}
      {status === "OBJECTED" && (
        <Callout tone="warn">
          The client objected on {fmtDateIn(event.planObjectedAt, zone)}: &ldquo;{event.planObjection}&rdquo;. If the objection is
          valid, reopen the plan, change the team or dates, and submit it again. If, having considered it, you keep the
          plan, record how the client then agreed.
        </Callout>
      )}
      {event.planSentAt && open && status !== "AGREED" && <PlanAgreementForm eventId={event.id} />}
      {event.planSentAt && open && (
        <p className="help">The team is fixed while the plan is with the client. Reopen the plan to change it.</p>
      )}
    </div>
  );
}

/** Whether the appointed team between them hold every client IAF code for every standard. */
function TeamCoverage({ gaps, codes, empty }: { gaps: { scheme: string; iafCode: number }[]; codes: number[]; empty: boolean }) {
  if (empty) return null;
  return gaps.length === 0 ? (
    <p className="mt-3 text-xs text-pen-green">Team covers IAF {codes.join(", ")} for every standard on this cycle.</p>
  ) : (
    <p className="mt-3 text-xs text-pen-amber">
      Not covered by the team: {gaps.map((g) => `IAF ${g.iafCode} · ${SCHEME_NAMES[g.scheme] ?? g.scheme}`).join(", ")}. Add a team member or technical
      expert allocated these codes (IAF MD 2).
    </p>
  );
}
