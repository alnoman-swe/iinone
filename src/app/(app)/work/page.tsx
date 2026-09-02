import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CircleSlash,
  ClipboardList,
  Flag,
  Handshake,
  ReceiptText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { currentActor } from "@/lib/session";
import { ROLES, STATES, type State } from "@/lib/domain";
import { forRoles, type Task, type TaskKind } from "@/lib/worklist";
import { workBoard } from "@/lib/worklist-server";
import { Empty, PageHeader, Stat, StatRow, Tag, fmtDate, fmtTime } from "@/components/ui";

/**
 * What is waiting on you.
 *
 * The register can only say what exists. This says what to do about it, and it
 * does so without a second source of truth: `triage()` reads the same
 * `offers()` that enforces every gate in the product, so a row here appearing
 * or disappearing is the workflow itself changing its mind, never a queue
 * drifting away from it.
 */

const TASK_ICON: Record<TaskKind, typeof Flag> = {
  REVIEW: ClipboardList,
  APR: ShieldCheck,
  FINDING: Flag,
  INVOICE: ReceiptText,
  APPOINTMENT: CalendarDays,
  PROPOSAL: Handshake,
  LEAD: Sparkles,
};

/** A deadline, said the way a person would say it. */
function due(task: Task) {
  if (task.dueIn === null) return null;
  if (task.dueIn < 0)
    return <span className="font-medium text-error">{Math.abs(task.dueIn)} days overdue</span>;
  if (task.dueIn === 0) return <span className="font-medium text-pen-amber">Due today</span>;
  if (task.dueIn <= 7) return <span className="text-pen-amber">in {task.dueIn} days</span>;
  return <span className="text-muted">{fmtDate(task.due)}</span>;
}

const greeting = (h: number) =>
  h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";

export default async function WorkPage() {
  const actor = await currentActor();
  const now = new Date();
  const { actionable, blocked, tasks, week } = await workBoard(actor, now);

  const mine = forRoles(tasks, actor.roles);
  const overdue = mine.filter((t) => t.dueIn !== null && t.dueIn < 0);
  const total = actionable.length + mine.length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}
        title={`${greeting(now.getHours())}, ${actor.name.split(" ")[0]}`}
        lead={
          total === 0
            ? "Nothing is waiting on you. Anything blocked or coming up is below."
            : `${total} thing${total === 1 ? "" : "s"} are waiting on you.`
        }
      />

      <StatRow>
        <Stat label="Waiting on you" value={String(total)} note="Moves and tasks you can take" />
        <Stat
          label="Overdue"
          value={String(overdue.length)}
          note="Past a date already"
          tone={overdue.length > 0 ? "alert" : undefined}
        />
        <Stat
          label="Blocked"
          value={String(blocked.length)}
          note="Nobody can move these"
          tone={blocked.length > 0 ? "alert" : undefined}
        />
        <Stat label="This week" value={String(week.length)} note="Visits and appointments" />
      </StatRow>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* ---- the moves this actor can make right now ---- */}
          <section className="reveal panel">
            <div className="panel-head">
              <h2 className="panel-title">Ready to move</h2>
              <span className="stamp">Cycles you can advance</span>
            </div>

            {actionable.length === 0 ? (
              <Empty>
                No cycle is waiting on a decision from you. That is either a quiet day or somebody
                else&rsquo;s queue — check Blocked below.
              </Empty>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {actionable.map((a) => (
                  <li key={`${a.cycleId}-${a.to}`}>
                    <Link
                      href={`/cycles/${a.cycleId}`}
                      className="flex items-center gap-4 px-6 py-3.5 transition-colors duration-150 hover:bg-cream-200"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">
                          {a.action}
                        </span>
                        <span className="stamp mt-0.5 block">
                          {a.clientName} · {a.reference} ·{" "}
                          {STATES[a.state as State] ?? a.state}
                        </span>
                      </span>
                      {a.waiting > 0 && (
                        <span className="stamp shrink-0">{a.waiting}d waiting</span>
                      )}
                      <ArrowRight size={16} className="shrink-0 text-primary" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ---- work that never moves `state` ---- */}
          <section className="reveal panel">
            <div className="panel-head">
              <h2 className="panel-title">Your tasks</h2>
              <span className="stamp">Filtered to your roles</span>
            </div>

            {mine.length === 0 ? (
              <Empty>Nothing outstanding against your roles.</Empty>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {mine.slice(0, 12).map((t) => {
                  const Icon = TASK_ICON[t.kind];
                  return (
                    <li key={t.id}>
                      <Link
                        href={t.href}
                        className="flex items-center gap-3.5 px-6 py-3.5 transition-colors duration-150 hover:bg-cream-200"
                      >
                        <Icon size={16} strokeWidth={2} className="shrink-0 text-muted" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">
                            {t.title}
                          </span>
                          <span className="stamp mt-0.5 block">{t.detail}</span>
                        </span>
                        <span className="shrink-0 text-xs">{due(t)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {mine.length > 12 && (
              <p className="stamp border-t border-outline-variant px-6 py-2.5">
                {mine.length - 12} more not shown.
              </p>
            )}
          </section>
        </div>

        <div className="space-y-6">
          {/* ---- the week ---- */}
          <section className="reveal panel">
            <div className="panel-head">
              <h2 className="panel-title">This week</h2>
              <span className="stamp">Next 7 days</span>
            </div>
            {week.length === 0 ? (
              <Empty>Nothing in the diary for the next seven days.</Empty>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {week.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={d.href}
                      className="flex gap-3 px-6 py-3 transition-colors duration-150 hover:bg-cream-200"
                    >
                      <span className="w-16 shrink-0">
                        <span className="block text-xs font-semibold text-ink">
                          {d.at.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit" })}
                        </span>
                        <span className="stamp">{fmtTime(d.at)}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{d.title}</span>
                        <span className="stamp block truncate">{d.detail}</span>
                      </span>
                      {d.kind === "AUDIT" && <Tag pen="blue">Audit</Tag>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ---- what nobody can move, and why ---- */}
          <section className="reveal panel">
            <div className="panel-head">
              <h2 className="panel-title">Blocked</h2>
              <span className="stamp">Refusals, verbatim</span>
            </div>
            {blocked.length === 0 ? (
              <Empty>Nothing is stuck. Every open cycle has a move available to somebody.</Empty>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {blocked.slice(0, 10).map((b) => (
                  <li key={b.cycleId} className="px-6 py-3.5">
                    <Link
                      href={`/cycles/${b.cycleId}`}
                      className="flex items-baseline justify-between gap-3"
                    >
                      <span className="truncate text-sm font-semibold text-ink hover:underline">
                        {b.clientName}
                      </span>
                      <span className="stamp shrink-0">{b.waiting}d</span>
                    </Link>
                    <ul className="mt-1.5 space-y-1">
                      {b.reasons.map((r) => (
                        <li key={r} className="flex gap-2 text-xs leading-relaxed text-muted">
                          <CircleSlash
                            size={13}
                            className="mt-0.5 shrink-0 text-error"
                            aria-hidden
                          />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
