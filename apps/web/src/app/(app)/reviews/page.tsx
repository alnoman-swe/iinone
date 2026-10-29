import Link from "next/link";
import { Prohibit } from "@/components/icons";

import { prisma } from "@/lib/db";
import { currentActor } from "@/lib/session";
import { REVIEW_OUTCOMES, REVIEW_TYPES } from "@iinone/core/domain";
import { pendingReviews } from "@/lib/worklist-server";
import { Empty, fmtDate, PageHeader, Stat, StatRow, STATUS_PEN, Tag } from "@/components/ui";

export const metadata = { title: "Reviews" };

/**
 * The sign-off queue.
 *
 * Every review in this product is a gate on one cycle, and `offers()` already
 * decides who may pass it. `pendingReviews()` reads those same gates as a
 * queue, so nothing here is a second opinion about eligibility — including the
 * impartiality refusals, which are stated up front rather than at the moment
 * somebody tries to sign.
 */
export default async function ReviewsPage() {
  const actor = await currentActor();
  const [queue, recent] = await Promise.all([
    pendingReviews(actor),
    prisma.review.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        reviewer: { select: { name: true } },
        cycle: {
          select: { id: true, reference: true, organization: { select: { name: true } } },
        },
      },
    }),
  ]);

  const mine = queue.filter((r) => r.blockedFor === null);
  const longest = queue.reduce((n, r) => Math.max(n, r.waitingDays), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reviews and decisions"
        title={`${queue.length} file${queue.length === 1 ? "" : "s"} awaiting sign-off`}
        lead="Application review, technical review and the certification decision, in one queue. A file you audited is refused here rather than at the moment you sign it — ISO 17021-1 §9.5."
      />

      <StatRow>
        <Stat label="Awaiting sign-off" value={String(queue.length)} note="Across every client" />
        <Stat label="Yours to take" value={String(mine.length)} note="Nothing bars you" />
        <Stat
          label="Barred to you"
          value={String(queue.length - mine.length)}
          note="Impartiality — somebody else signs"
        />
        <Stat
          label="Longest wait"
          value={longest ? `${longest}d` : "—"}
          note="Since the file last moved"
          tone={longest > 14 ? "alert" : undefined}
        />
      </StatRow>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">Awaiting sign-off</h2>
          <span className="stamp">Longest waiting first</span>
        </div>

        {queue.length === 0 ? (
          <Empty>
            No file is waiting on a review. The queue fills as applications, audits and decisions
            reach their gates.
          </Empty>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {queue.map((r) => (
              <li key={`${r.cycleId}-${r.type}`} className="px-6 py-3.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Link
                    href={`/cycles/${r.cycleId}`}
                    className="text-sm font-semibold text-ink hover:underline"
                  >
                    {r.clientName}
                  </Link>
                  {/* The state is what decides the review type, so naming both says it twice. */}
                  <Tag pen={r.blockedFor ? "muted" : "blue"}>{r.typeLabel}</Tag>
                  <span className="stamp">{r.reference}</span>
                  <span className="stamp ml-auto shrink-0">{r.waitingDays}d waiting</span>
                </div>

                {r.blockedFor ? (
                  <p className="mt-1 flex gap-2 text-xs leading-relaxed text-muted">
                    <Prohibit size={13} className="mt-0.5 shrink-0 text-error" aria-hidden />
                    <span>{r.blockedFor}</span>
                  </p>
                ) : (
                  <Link href={`/cycles/${r.cycleId}`} className="stamp mt-1 block hover:text-ink">
                    Record the {r.typeLabel.toLowerCase()} →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="reveal panel">
        <div className="panel-head">
          <h2 className="panel-title">Recently recorded</h2>
          <span className="stamp">Who signed, and what they concluded</span>
        </div>

        {recent.length === 0 ? (
          <Empty>Nothing signed off yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Review</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Reviewer</th>
                  <th scope="col">Recorded</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="font-sans">
                      <Link
                        href={`/cycles/${r.cycleId}`}
                        className="font-medium hover:underline"
                      >
                        {r.cycle.organization.name}
                      </Link>
                    </td>
                    <td>{r.cycle.reference}</td>
                    <td className="font-sans">
                      {REVIEW_TYPES[r.type as keyof typeof REVIEW_TYPES] ?? r.type}
                    </td>
                    <td>
                      <Tag pen={STATUS_PEN[r.outcome] ?? "muted"}>{REVIEW_OUTCOMES[r.outcome as keyof typeof REVIEW_OUTCOMES] ?? r.outcome}</Tag>
                    </td>
                    <td className="font-sans">{r.reviewer.name}</td>
                    <td>{fmtDate(r.completedAt ?? r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
