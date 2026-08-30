import Link from "next/link";
import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { board, visibleOnBoard, type BoardStage } from "@/lib/pipeline";
import { NewCycleForm } from "@/components/NewCycleForm";
import { PipelineBoard, type LeadView } from "@/components/PipelineBoard";
import { Empty, fmtMoney } from "@/components/ui";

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
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Sales pipeline</p>
          <h1 className="page-title mt-2">
            {totals.openCount} open lead{totals.openCount === 1 ? "" : "s"} before application
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Columns are yours to define. Once a lead reaches a column that converts it, the cycle
            leaves this board and picks up the accredited lifecycle, which is not editable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/pipeline/stages" className="btn btn-quiet">
            Edit columns
          </Link>
          {canEdit && <NewCycleForm returnTo="/pipeline" />}
        </div>
      </header>

      {/* Instrument readout: what the board is worth, and what is going wrong. */}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {(
          [
            ["Open pipeline", fmtMoney(totals.openValue), "Sum of every open lead"],
            ["Weighted forecast", fmtMoney(totals.forecast), "Discounted by column probability"],
            ["Converted", fmtMoney(totals.wonValue), `${totals.wonCount} in the last 60 days`],
            [
              "Needs chasing",
              String(totals.stale),
              "Overdue action, or too long in a column",
            ],
          ] as const
        ).map(([label, value, note], i) => (
          <div key={label} className="rounded-2xl bg-surface-container px-6 py-5 shadow-sm">
            <dt className="eyebrow">{label}</dt>
            <dd
              className={`num mt-1.5 text-2xl font-medium ${i === 3 && totals.stale > 0 ? "text-error" : ""}`}
            >
              {value}
            </dd>
            <p className="stamp mt-1">{note}</p>
          </div>
        ))}
      </dl>

      {!canEdit && (
        <p className="rounded-2xl bg-warning-container px-6 py-4 text-sm text-on-warning-container">
          You are signed in without a Business Development or administrator role, so the board is
          read-only. Switch role in the header to move leads.
        </p>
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
