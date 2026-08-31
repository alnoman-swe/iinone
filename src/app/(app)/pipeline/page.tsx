import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { board, visibleOnBoard, type BoardStage } from "@/lib/pipeline";
import { NewCycleForm } from "@/components/NewCycleForm";
import { PipelineBoard, type LeadView } from "@/components/PipelineBoard";
import { StageManager, type StageRow } from "@/components/StageManager";
import { Callout, Empty, fmtMoney, PageHeader, Stat, StatRow } from "@/components/ui";

export default async function PipelinePage() {
  const [stageRows, cycles, users, actor] = await Promise.all([
    prisma.pipelineStage.findMany({ where: { archived: false }, orderBy: { order: "asc" } }),
    prisma.certificationCycle.findMany({
      where: { stageId: { not: null } },
      include: { organization: true, owner: true },
      orderBy: { stageEnteredAt: "asc" },
    }),
    prisma.user.findMany({ orderBy: { name: "asc" } }),
    currentActor(),
  ]);

  const stages: BoardStage[] = stageRows;
  const byId = new Map(stages.map((s) => [s.id, s]));

  // How many leads each column holds — what makes a column safe to remove.
  const held = new Map<string, number>();
  for (const c of cycles) held.set(c.stageId!, (held.get(c.stageId!) ?? 0) + 1);
  const stageRowsWithCounts: StageRow[] = stages.map((s) => ({
    ...s,
    guidance: s.guidance ?? "",
    leadCount: held.get(s.id) ?? 0,
  }));

  const onBoard = cycles.filter((c) => {
    const stage = byId.get(c.stageId!);
    return stage ? visibleOnBoard(c, stage) : false;
  });

  const leads: LeadView[] = onBoard.map((c) => ({
    id: c.id,
    reference: c.reference,
    client: c.organization.name,
    sector: c.organization.sector,
    state: c.state,
    stageId: c.stageId,
    stageEnteredAt: c.stageEnteredAt,
    estimatedValue: c.estimatedValue,
    source: c.source,
    nextAction: c.nextAction,
    nextActionAt: c.nextActionAt,
    lostReason: c.lostReason,
    scopeStatement: c.scopeStatement,
    standards: JSON.parse(c.schemes || "[]").map((s: { scheme: string }) => s.scheme),
    ownerId: c.ownerId,
    ownerName: c.owner?.name ?? null,
    contactName: c.organization.contactName,
    contactEmail: c.organization.contactEmail,
    contactPhone: c.organization.contactPhone,
  }));

  const totals = board(stages, leads);
  const canEdit = actor.roles.includes("SALES") || actor.roles.includes("ADMIN");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Business development"
        title="Sales pipeline"
        lead="Every lead before application. Reaching a converting column hands the cycle to the accredited lifecycle, which this board cannot edit."
        actions={
          <>
            <StageManager stages={stageRowsWithCounts} />
            {canEdit && <NewCycleForm returnTo="/pipeline" />}
          </>
        }
      />

      {/* Instrument readout: what the board is worth, and what is going wrong. */}
      <StatRow>
        <Stat
          label="Open pipeline"
          value={fmtMoney(totals.openValue)}
          note={`${totals.openCount} lead${totals.openCount === 1 ? "" : "s"}`}
        />
        <Stat
          label="Weighted forecast"
          value={fmtMoney(totals.forecast)}
          note="By column probability"
        />
        <Stat
          label="Converted"
          value={fmtMoney(totals.wonValue)}
          note={`${totals.wonCount} in 60 days`}
        />
        <Stat
          label="Needs chasing"
          value={String(totals.stale)}
          note="Overdue or stalled"
          tone={totals.stale > 0 ? "alert" : undefined}
        />
      </StatRow>

      {!canEdit && (
        <Callout tone="warn" title="Read-only board">
          You are signed in without a Business Development or administrator role. Switch role in the
          sidebar to move leads.
        </Callout>
      )}

      {stages.length === 0 ? (
        <section className="panel">
          <Empty>
            No columns yet. Use <strong>Edit columns</strong> above to add the first one and start
            tracking leads.
          </Empty>
        </section>
      ) : (
        <PipelineBoard
          stages={stages}
          leads={leads}
          users={users.map((u) => ({ id: u.id, name: u.name }))}
          canEdit={canEdit}
        />
      )}
    </div>
  );
}
