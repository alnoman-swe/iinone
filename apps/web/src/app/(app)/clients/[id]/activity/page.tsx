import Link from "next/link";

import { prisma } from "@/lib/db";
import { STATES, type State } from "@iinone/core/domain";
import { Empty, fmtDateTime, Tag } from "@/components/ui";

export const metadata = { title: "Client activity" };

/**
 * What has happened to this client, in order.
 *
 * Rows are matched on the organisation *or* on any of its cycles: a change of
 * contact belongs to the client, a state transition belongs to a file, and
 * anyone reconstructing how a decision was reached needs both on one timeline.
 * ISO 17021-1 §8.5 — nothing here is editable, and nothing is ever deleted.
 */
export default async function ClientActivity({ params }: PageProps<"/clients/[id]/activity">) {
  const { id } = await params;

  const entries = await prisma.auditLog.findMany({
    where: { OR: [{ organizationId: id }, { cycle: { organizationId: id } }] },
    orderBy: { at: "desc" },
    take: 200,
    include: {
      actor: { select: { name: true } },
      cycle: { select: { id: true, reference: true } },
    },
  });

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Activity</h2>
        <span className="stamp">Append-only · ISO 17021-1 §8.5</span>
      </div>

      {entries.length === 0 ? (
        <Empty>Nothing recorded against this client yet.</Empty>
      ) : (
        <ol className="border-t border-outline-variant">
          {entries.map((e) => (
            <li
              key={e.id}
              className="grid grid-cols-[11rem_1fr] gap-4 border-b border-outline-variant px-6 py-3.5 last:border-b-0"
            >
              <span className="num text-xs text-muted">{fmtDateTime(e.at)}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{e.action}</span>
                  {e.toState && (
                    <Tag pen={e.toState === "CERTIFIED" ? "green" : "blue"}>
                      {STATES[e.toState as State] ?? e.toState}
                    </Tag>
                  )}
                </div>
                <div className="stamp mt-0.5 whitespace-normal">
                  {e.actor?.name ?? "Public form"}
                  {e.cycle && (
                    <>
                      {" · "}
                      <Link href={`/cycles/${e.cycle.id}`} className="num underline">
                        {e.cycle.reference}
                      </Link>
                    </>
                  )}
                  {e.detail && ` · ${e.detail}`}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
