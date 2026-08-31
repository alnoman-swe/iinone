import Link from "next/link";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { board, visibleOnBoard, type BoardStage } from "@/lib/pipeline";
import { NewCycleForm } from "@/components/NewCycleForm";
import { PipelineBoard, type LeadView } from "@/components/PipelineBoard";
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
        eyebrow="Sales pipeline"
        title={`${totals.openCount} open lead${totals.openCount === 1 ? "" : "s"} before application`}
        lead="Columns are yours to define. Once a lead reaches a column that converts it, the cycle leaves this board and picks up the accredited lifecycle, which is not editable."
        actions={
          <>
            <Link href="/pipeline/stages" className="btn btn-quiet">
              Edit columns
            </Link>
            {canEdit && <NewCycleForm returnTo="/pipeline" />}
          </>
        }
      />

      {/* Instrument readout: what the board is worth, and what is going wrong. */}
      <StatRow>
        <Stat label="Open pipeline" value={fmtMoney(totals.openValue)} note="Sum of every open lead" />
        <Stat
          label="Weighted forecast"
          value={fmtMoney(totals.forecast)}
          note="Discounted by column probability"
        />
        <Stat
          label="Converted"
          value={fmtMoney(totals.wonValue)}
          note={`${totals.wonCount} in the last 60 days`}
        />
        <Stat
          label="Needs chasing"
          value={String(totals.stale)}
          note="Overdue action, or too long in a column"
          tone={totals.stale > 0 ? "alert" : undefined}
        />
      </StatRow>

      {!canEdit && (
        <Callout tone="warn" title="Read-only board">
          You are signed in without a Business Development or administrator role. Switch role in the
          header to move leads.
        </Callout>
      )}

      {stages.length === 0 ? (
        <section className="panel">
          <Empty>
            No columns yet. <Link href="/pipeline/stages" className="underline">Add the first one</Link> to
            start tracking leads.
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
