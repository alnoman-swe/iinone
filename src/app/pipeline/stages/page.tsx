import Link from "next/link";
import { prisma } from "@/lib/db";
import { STAGE_KINDS } from "@/lib/pipeline";
import { createStage } from "@/app/actions";
import { StageManager, type StageRow } from "@/components/StageManager";

export default async function StagesPage() {
  const [stages, counts] = await Promise.all([
    prisma.pipelineStage.findMany({ where: { archived: false }, orderBy: { order: "asc" } }),
    prisma.certificationCycle.groupBy({ by: ["stageId"], _count: { _all: true } }),
  ]);
  const held = new Map(counts.map((c) => [c.stageId, c._count._all]));

  const rows: StageRow[] = stages.map((s) => ({ ...s, leadCount: held.get(s.id) ?? 0 }));

  return (
    <div className="space-y-8">
      <header>
        <Link href="/pipeline" className="stamp hover:text-ink">
          ← Back to the board
        </Link>
        <p className="eyebrow mt-3">Pipeline columns</p>
        <h1 className="page-title mt-2">
          Shape the funnel to how you actually sell
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          Rename, reorder, recolour and add columns freely — this is your commercial process. The
          one thing a column cannot do is invent a certification state: the only lifecycle steps it
          may drive are converting a lead to an application, or refusing it. Everything after that
          runs on the accredited workflow, where role and impartiality checks apply.
        </p>
      </header>

      <StageManager stages={rows} />

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Add a column</h2>
          <span className="stamp">Appended to the right</span>
        </div>
        <form action={createStage} className="grid gap-3 p-4 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="name">
              Name
            </label>
            <input id="name" name="name" className="input" placeholder="e.g. Site visit booked" required />
          </div>
          <div>
            <label className="label" htmlFor="probability">
              Win probability
            </label>
            <input
              id="probability"
              name="probability"
              type="number"
              min={0}
              max={100}
              defaultValue={50}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="pen">
              Colour
            </label>
            <select id="pen" name="pen" className="input" defaultValue="blue">
              <option value="muted">muted</option>
              <option value="blue">blue</option>
              <option value="green">green</option>
              <option value="amber">amber</option>
              <option value="red">red</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="kind">
              Behaviour
            </label>
            <select id="kind" name="kind" className="input" defaultValue="OPEN">
              {Object.entries(STAGE_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end sm:col-span-2">
            <button className="btn" type="submit">
              Add column
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
