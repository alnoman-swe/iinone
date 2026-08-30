import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { AUDIT_TYPES, FINDING_STATES, FINDING_TYPES, TEAM_ROLES } from "@/lib/domain";
import { impartialityBlock } from "@/lib/workflow";
import { addFinding, assignTeamMember, completeAudit, planAudit, removeTeamMember } from "@/app/actions";
import { AuditActions } from "@/components/AuditActions";
import { FindingRow } from "@/components/FindingRow";
import { Empty, fmtDate, FINDING_PEN, STATUS_PEN, Tag } from "@/components/ui";

export default async function AuditsPage({ params }: PageProps<"/cycles/[id]">) {
  const { id } = await params;
  const [cycle, actor, auditors] = await Promise.all([
    prisma.certificationCycle.findUnique({
      where: { id },
      include: {
        auditEvents: {
          orderBy: { createdAt: "asc" },
          include: {
            team: { include: { user: true } },
            findings: { orderBy: { reference: "asc" } },
          },
        },
        reviews: true,
        risks: true,
        forms: true,
        aprs: true,
        proposals: true,
        certificate: true,
      },
    }),
    currentActor(),
    prisma.user.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!cycle) notFound();

  const conflict = impartialityBlock({ cycle, actor }, "TECHNICAL");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] leading-relaxed text-muted">
          Findings raised here drive the gates on this cycle. A major non-conformity blocks the
          certification decision until it is closed.
        </p>
        <AuditActions cycleId={cycle.id} existing={cycle.auditEvents.map((a) => a.type)} />
      </div>

      {conflict && (
        <p className="panel border-pen-amber bg-wash-amber px-4 py-2.5 text-[13px] text-pen-amber">
          You are on the audit team for this cycle, so you cannot carry out its technical review or
          certification decision.
        </p>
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
              <span className="text-[15px] font-semibold">
                {AUDIT_TYPES[event.type as keyof typeof AUDIT_TYPES] ?? event.type}
              </span>
              <Tag pen={STATUS_PEN[event.status] ?? "muted"}>{event.status}</Tag>
            </h2>
            <span className="stamp">
              {event.mandays} mandays · {fmtDate(event.actualStart ?? event.plannedStart)}
            </span>
          </div>

          <div className="grid gap-px bg-hairline md:grid-cols-2">
            <div className="bg-panel p-4">
              <div className="eyebrow mb-2">Audit team</div>
              {event.team.length === 0 ? (
                <p className="help">Nobody appointed yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {event.team.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2 text-[13px]">
                      <span>
                        {m.user.name}
                        <span className="ml-2 stamp">
                          {TEAM_ROLES[m.role as keyof typeof TEAM_ROLES] ?? m.role}
                        </span>
                      </span>
                      <form action={removeTeamMember.bind(null, m.id)}>
                        <button className="stamp hover:text-pen-red" type="submit">
                          Remove
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}

              <form
                action={assignTeamMember.bind(null, event.id)}
                className="mt-3 flex flex-wrap items-end gap-2"
              >
                <select name="userId" className="input w-auto flex-1" aria-label="Auditor">
                  {auditors.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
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
                <button className="btn btn-quiet" type="submit">
                  Appoint
                </button>
              </form>
            </div>

            <div className="bg-panel p-4">
              <div className="eyebrow mb-2">Conclusion</div>
              {event.status === "COMPLETE" ? (
                <>
                  <p className="text-[13px] leading-relaxed">{event.conclusion || "—"}</p>
                  {event.recommendation && (
                    <p className="mt-2 border-l-2 border-pen-green pl-2 text-[13px] text-muted">
                      {event.recommendation}
                    </p>
                  )}
                </>
              ) : (
                <form action={completeAudit.bind(null, event.id)} className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input name="actualStart" type="date" className="input" aria-label="Start date" />
                    <input name="actualEnd" type="date" className="input" aria-label="End date" />
                  </div>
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
                  <button className="btn" type="submit">
                    Report audit complete
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="border-t border-hairline">
            <div className="flex items-baseline justify-between px-4 py-2">
              <span className="eyebrow">Findings</span>
              <span className="stamp">{event.findings.length} raised</span>
            </div>

            {event.findings.length === 0 ? (
              <p className="px-4 pb-3 text-[13px] text-muted">Nothing raised on this audit.</p>
            ) : (
              <ul className="divide-y divide-hairline border-t border-hairline">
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
                    }}
                  />
                ))}
              </ul>
            )}

            <form
              action={addFinding.bind(null, event.id)}
              className="grid gap-2 border-t border-hairline p-4 sm:grid-cols-[120px_160px_1fr_auto]"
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
              <button className="btn" type="submit">
                Raise
              </button>
            </form>
          </div>
        </section>
      ))}
    </div>
  );
}
