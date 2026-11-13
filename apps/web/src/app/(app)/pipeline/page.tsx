import { api, type Data } from "@/lib/api";
import type { PipelineService } from "api/work/pipeline.service";
import { currentActor } from "@/lib/session";
import { visibleOnBoard, type BoardStage } from "@iinone/core/pipeline";
import { NewCycleForm } from "@/components/NewCycleForm";
import { PipelineBoard, type LeadView } from "@/components/PipelineBoard";
import { StageManager, type StageRow } from "@/components/StageManager";
import { Callout, Empty, PageHeader } from "@/components/ui";
import { todayIn } from "@iinone/core/timezone";

export const metadata = { title: "Pipeline" };

export default async function PipelinePage() {
  const [{ stages: stageRows, cycles, users }, actor] = await Promise.all([
    api<Data<PipelineService["board"]>>("/pipeline"),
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

  // Calendar dates on the board (next action) are compared with the office's today.
  const today = todayIn(actor.bodyZone);
  const onBoard = cycles.filter((c) => {
    const stage = byId.get(c.stageId!);
    return stage ? visibleOnBoard(c, stage, today) : false;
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

  const canEdit = actor.roles.includes("SALES") || actor.roles.includes("ADMIN");

  return (
    /* The board owns the viewport: the header is flex-none, the board flex-1,
       and only the columns scroll. */
    <div className="board-page">
      {!canEdit && (
        <Callout tone="warn" title="Read-only board">
          You are signed in without a Business Development or administrator role. Switch role in the
          sidebar to move leads.
        </Callout>
      )}

      {stages.length === 0 ? (
        <>
          <PageHeader
            eyebrow="Business development"
            title="Sales pipeline"
            actions={<StageManager stages={stageRowsWithCounts} />}
          />
          <section className="panel">
            <Empty>
            No columns yet. Use <strong>Edit columns</strong> above to add the first one and start
              tracking leads.
            </Empty>
          </section>
        </>
      ) : (
        <PipelineBoard
          stages={stages}
          leads={leads}
          users={users.map((u) => ({ id: u.id, name: u.name }))}
          canEdit={canEdit}
          todayKey={today.toISOString().slice(0, 10)}
          actions={
            <>
              <StageManager stages={stageRowsWithCounts} />
              {canEdit && <NewCycleForm returnTo="/pipeline" />}
            </>
          }
        />
      )}
    </div>
  );
}
