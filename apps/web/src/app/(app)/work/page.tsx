import Link from "next/link";
import {
  ArrowRight,
  CalendarDots,
  ClipboardText,
  Flag,
  Handshake,
  Prohibit,
  Receipt,
  ShieldCheck,
  Sparkle,
} from "@/components/icons";

import { currentActor } from "@/lib/session";
import { ROLES, STATES, type State } from "@iinone/core/domain";
import { forRoles, type Task, type TaskKind } from "@iinone/core/worklist";
import { api, type Data } from "@/lib/api";
import type { WorkService } from "api/work/work.service";
import { Empty, Tag, fmtDate, fmtTime } from "@/components/ui";

export const metadata = { title: "My work" };

/**
 * What is waiting on you.
 *
 * The register can only say what exists. This says what to do about it, and it
 * does so without a second source of truth: `triage()` reads the same
 * `offers()` that enforces every gate in the product, so a row here appearing
 * or disappearing is the workflow itself changing its mind, never a queue
 * drifting away from it.
 *
 * The screen is laid out as a desk rather than a register: the spine's dark
 * material carries the counts as one readout, and each panel below owns a pen
 * it never lends out, so the porcelain that is left is free to mean urgency —
 * a red left edge is late, an amber one is today, and that is readable without
 * reading a single date.
 */

const TASK_ICON: Record<TaskKind, typeof Flag> = {
  REVIEW: ClipboardText,
  APR: ShieldCheck,
  FINDING: Flag,
  INVOICE: Receipt,
  APPOINTMENT: CalendarDots,
  PROPOSAL: Handshake,
  LEAD: Sparkle,
};

/**
 * Each panel's pen, held in one place so no two lanes can drift onto one hue.
 * `--pen` rules the head and titles it; `--wash` tints it. Both are tokens the
 * product already owns, so a lane cannot invent a colour of its own.
 */
const lane = (pen: string, wash: string) =>
  ({ "--pen": `var(${pen})`, "--wash": `var(${wash})` }) as React.CSSProperties;
const LANE = {
  move: lane("--color-forest-600", "--color-forest-100"),
  tasks: lane("--color-iris-500", "--color-iris-100"),
  week: lane("--color-pen-teal", "--color-mint-100"),
  blocked: lane("--color-error", "--color-error-container"),
};

/** A deadline, said the way a person would say it. */
function due(task: Task) {
  if (task.dueIn === null) return null;
  if (task.dueIn < 0)
    return <span className="font-semibold text-error">{Math.abs(task.dueIn)}d late</span>;
  if (task.dueIn === 0) return <span className="font-semibold text-pen-amber">Today</span>;
  if (task.dueIn <= 7) return <span className="text-pen-amber">{task.dueIn}d</span>;
  return <span className="text-muted">{fmtDate(task.due)}</span>;
}

/** The left edge's three states, from the one number that decides them. */
const edge = (dueIn: number | null) =>
  dueIn === null ? undefined : dueIn < 0 ? "over" : dueIn === 0 ? "today" : undefined;

const greeting = (h: number) =>
  h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";

export default async function WorkPage() {
  const actor = await currentActor();
  const now = new Date();
  const { actionable, blocked, tasks, week } = await api<Data<WorkService["board"]>>("/work");

  const mine = forRoles(tasks, actor.roles);
  const overdue = mine.filter((t) => t.dueIn !== null && t.dueIn < 0);
  const total = actionable.length + mine.length;

  return (
    <div className="space-y-6">
      {/* ---- the readout: who you are, and the four numbers that decide the day ---- */}
      <section className="desk">
        <div className="desk-head">
          <p className="desk-role">{actor.roles.map((r) => ROLES[r]).join(" · ") || "No role"}</p>
          <h1 className="desk-title">
            {greeting(now.getHours())}, {actor.name.split(" ")[0]}
          </h1>
          <p className="desk-lead">
            {total === 0
              ? "Nothing is waiting on you. Anything blocked or coming up is below."
              : `${total} thing${total === 1 ? "" : "s"} are waiting on you.`}
          </p>
        </div>

        <dl className="desk-row">
          <div className="desk-stat desk-lead-stat">
            <dt className="desk-label">Waiting on you</dt>
            <dd>
              <span className="desk-value">{total}</span>
              <span className="desk-note">Moves and tasks you can take</span>
            </dd>
          </div>
          <div className="desk-stat" data-alert={overdue.length > 0}>
            <dt className="desk-label">Overdue</dt>
            <dd>
              <span className="desk-value">{overdue.length}</span>
              <span className="desk-note">Past a date already</span>
            </dd>
          </div>
          <div className="desk-stat" data-alert={blocked.length > 0}>
            <dt className="desk-label">Blocked</dt>
            <dd>
              <span className="desk-value">{blocked.length}</span>
              <span className="desk-note">Nobody can move these</span>
            </dd>
          </div>
          <div className="desk-stat">
            <dt className="desk-label">This week</dt>
            <dd>
              <span className="desk-value">{week.length}</span>
              <span className="desk-note">Visits and appointments</span>
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* ---- the moves this actor can make right now ---- */}
          <section className="reveal panel work-panel" style={LANE.move}>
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
                    <Link href={`/cycles/${a.cycleId}`} className="work-row">
                      <span className="min-w-0 flex-1">
                        <span className="work-row-name">{a.action}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate text-xs font-medium text-muted">
                            {a.clientName}
                          </span>
                          <span className="work-ref">{a.reference}</span>
                        </span>
                      </span>
                      <span className="hidden shrink-0 text-xs text-muted sm:block">
                        {STATES[a.state as State] ?? a.state}
                      </span>
                      {a.waiting > 0 && <span className="stamp shrink-0">{a.waiting}d</span>}
                      <ArrowRight
                        size={16}
                        className="work-arrow shrink-0 text-primary"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ---- work that never moves `state` ---- */}
          <section className="reveal panel work-panel" style={LANE.tasks}>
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
                      <Link href={t.href} className="work-row" data-due={edge(t.dueIn)}>
                        <Icon
                          size={16}
                          className="shrink-0 text-charcoal-500"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="work-row-name">{t.title}</span>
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
          {/* ---- the week, read down a rail ---- */}
          <section className="reveal panel work-panel" style={LANE.week}>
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
                    <Link href={d.href} className="work-row items-start">
                      <span className="work-when">
                        <span className="work-day">
                          {d.at.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit" })}
                        </span>
                        <span className="stamp">{fmtTime(d.at)}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="work-row-name">{d.title}</span>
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
          <section className="reveal panel work-panel" style={blocked.length ? LANE.blocked : LANE.move}>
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
                      <span className="work-row-name truncate hover:underline">{b.clientName}</span>
                      <span className="work-ref shrink-0">{b.waiting}d</span>
                    </Link>
                    <ul className="mt-2 space-y-1.5">
                      {b.reasons.map((r) => (
                        <li key={r} className="work-refusal">
                          <Prohibit size={13} className="mt-0.5 shrink-0 text-error" aria-hidden />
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
