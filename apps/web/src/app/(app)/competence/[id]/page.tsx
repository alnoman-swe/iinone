import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { CompetenceService } from "api/staff/competence.service";
import { currentActor } from "@/lib/session";
import { FUNCTIONS, IAF_CODES, isLive, RATINGS, RECORD_KINDS, STANDINGS, WITNESS_OUTCOMES, type RecordKind } from "@iinone/core/competence";
import { ROLES, SCHEME_NAMES, TEAM_ROLES } from "@iinone/core/domain";
import { addCompetenceRecord, grantCodes, removeCompetenceRecord, withdrawAllocation } from "@/app/staff-actions";
import { ActionForm, Submit } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { Breadcrumb, Callout, Empty, fmtDate, Stat, StatRow, Tag, type Pen } from "@/components/ui";

export const metadata = { title: "Competence file" };

const STANDING_PEN: Record<string, Pen> = { OK: "green", DUE: "amber", ACTION: "red" };
const OUTCOME_PEN: Record<string, Pen> = { SATISFACTORY: "green", IMPROVE: "amber", UNSATISFACTORY: "red" };

type File = Data<CompetenceService["person"]>;
type Rec = File["user"]["competenceRecords"][number];

export default async function CompetenceFilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [file, actor] = await Promise.all([api<File>(`/competence/${id}`), currentActor()]);
  const { user, roles, flags, performance: perf, staff, visits } = file;
  const editable = actor.roles.includes("SCHEME_MANAGER") || actor.roles.includes("ADMIN");
  const assessors = staff.filter((s) => s.id !== user.id);
  const of = (k: RecordKind) => user.competenceRecords.filter((r) => r.kind === k);
  const avg = perf.ratings.length ? (perf.ratings.reduce((n, r) => n + r.rating, 0) / perf.ratings.length).toFixed(1) : "—";
  const live = user.allocations.filter((a) => isLive(a));
  const past = user.allocations.filter((a) => !isLive(a));

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ href: "/competence", label: "Competence" }, { label: user.name }]} />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="page-title">{user.name}</h1>
          <p className="mt-1 text-sm text-muted">{roles.map((r) => ROLES[r]).join(" · ") || "No role"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tag pen={STANDING_PEN[file.standing]}>{STANDINGS[file.standing]}</Tag>
          {actor.roles.includes("ADMIN") && (
            <>
              <Link href={`/payouts/${user.id}`} className="btn btn-sm btn-quiet">
                Payouts
              </Link>
              <Link href={`/settings/people/${user.id}`} className="btn btn-sm btn-quiet">
                Profile and roles
              </Link>
            </>
          )}
        </div>
      </header>

      {flags.length > 0 && (
        <Callout tone={flags.some((f) => f.level === "red") ? "danger" : "warn"} title="What this file needs">
          <ul className="list-disc space-y-0.5 pl-4">
            {flags.map((f) => (
              <li key={f.text}>{f.text}</li>
            ))}
          </ul>
        </Callout>
      )}

      <StatRow>
        <Stat label="Audits, last 12 months" value={String(perf.audits12m)} note={`${perf.led12m} as team leader · ${perf.auditsAllTime} all time`} />
        <Stat label="Audit days, last 12 months" value={String(perf.days12m)} note="Their share of the team's days" />
        <Stat label="Reviews and decisions" value={String(perf.reviews12m)} note="Last 12 months" />
        <Stat label="Average evaluation" value={avg} note={`${perf.ratings.length} evaluation(s) · findings ${perf.findings12m.MAJOR ?? 0} major, ${perf.findings12m.MINOR ?? 0} minor`} />
      </StatRow>

      {/* IAF code allocation */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">IAF code allocation</h2>
        </div>
        <p className="max-w-prose px-5 pb-4 text-sm text-on-surface-variant sm:px-6">
          Which standards and IAF codes this person may audit, or review and decide on (IAF MD 2). The audit team must cover the client&apos;s
          codes; the technical reviewer must hold them.
        </p>
        {live.length === 0 ? (
          <Empty>No codes allocated.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Standard</th>
                  <th scope="col">IAF code</th>
                  <th scope="col">For</th>
                  <th scope="col">Basis</th>
                  <th scope="col">Granted</th>
                  <th scope="col">Expires</th>
                  {editable && <th scope="col"><span className="sr-only">Withdraw</span></th>}
                </tr>
              </thead>
              <tbody>
                {live.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap">{SCHEME_NAMES[a.scheme] ?? a.scheme}</td>
                    <td>
                      <span className="num font-medium">{a.iafCode}</span> <span className="text-sm text-muted">{IAF_CODES[a.iafCode]}</span>
                    </td>
                    <td className="whitespace-nowrap text-sm">{FUNCTIONS[a.function as keyof typeof FUNCTIONS] ?? a.function}</td>
                    <td className="max-w-xs text-sm">{a.basis}</td>
                    <td className="num whitespace-nowrap text-sm">
                      {fmtDate(a.grantedAt)}
                      {a.grantedBy && <span className="help block">by {a.grantedBy.name}</span>}
                    </td>
                    <td className="num whitespace-nowrap text-sm">{a.expiresAt ? fmtDate(a.expiresAt) : "—"}</td>
                    {editable && (
                      <td>
                        <details>
                          <summary className="btn-text btn-sm cursor-pointer list-none">Withdraw</summary>
                          <ActionForm action={withdrawAllocation.bind(null, user.id, a.id)} success="Allocation withdrawn" className="mt-2 flex gap-2">
                            <input name="reason" className="input input-dense w-48" placeholder="Why" required aria-label="Reason" />
                            <ConfirmSubmit message={`Withdraw IAF ${a.iafCode} for ${SCHEME_NAMES[a.scheme]}?`} className="btn-danger btn-sm">
                              Withdraw
                            </ConfirmSubmit>
                          </ActionForm>
                        </details>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {past.length > 0 && (
          <details className="border-t border-outline-variant px-5 py-3 sm:px-6">
            <summary className="cursor-pointer text-sm text-muted">{past.length} withdrawn or expired</summary>
            <ul className="mt-2 space-y-1 text-sm">
              {past.map((a) => (
                <li key={a.id} className="text-muted">
                  {SCHEME_NAMES[a.scheme] ?? a.scheme} · IAF {a.iafCode} · {FUNCTIONS[a.function as keyof typeof FUNCTIONS]} —{" "}
                  {a.withdrawnAt ? `withdrawn ${fmtDate(a.withdrawnAt)}: ${a.withdrawnReason}` : `expired ${fmtDate(a.expiresAt)}`}
                </li>
              ))}
            </ul>
          </details>
        )}
        {editable && (
          <details className="border-t border-outline-variant">
            <summary className="cursor-pointer list-none px-5 py-4 text-sm font-medium text-primary sm:px-6">+ Allocate codes</summary>
            <ActionForm action={grantCodes.bind(null, user.id)} success="Codes allocated" className="space-y-4 px-5 pb-5 sm:px-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Select name="scheme" label="Standard" options={Object.entries(SCHEME_NAMES)} />
                <Select name="function" label="For" options={Object.entries(FUNCTIONS)} />
                <Input name="expiresAt" label="Valid until" type="date" help="Blank: until withdrawn." />
              </div>
              <fieldset>
                <legend className="label">IAF codes</legend>
                <div className="mt-1 grid max-h-52 grid-cols-1 gap-x-3 overflow-y-auto rounded-lg border border-outline-variant px-3 py-2 sm:grid-cols-3">
                  {Object.entries(IAF_CODES).map(([code, name]) => (
                    <label key={code} className="flex cursor-pointer items-start gap-2 py-1 text-sm">
                      <input type="checkbox" name="iafCodes" value={code} className="mt-0.5 accent-primary" />
                      <span>
                        <span className="num font-medium">{code}</span> {name}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <Input name="basis" label="Basis" required placeholder="e.g. 8 years in textile QA; 5 audits under supervision in IAF 4; sector training 2025" />
              <div className="flex justify-end">
                <Submit busyText="Allocating…">Allocate</Submit>
              </div>
            </ActionForm>
          </details>
        )}
      </section>

      <RecordPanel
        title="Induction and training"
        hint="Induction to the body's procedures, lead auditor courses, sector training, CPD and calibration meetings."
        records={[...of("INDUCTION"), ...of("TRAINING")].sort((a, b) => +b.date - +a.date)}
        editable={editable}
        userId={user.id}
        row={(r) => (
          <>
            <span className="font-medium">{r.title}</span>
            <span className="help ml-2">
              {RECORD_KINDS[r.kind as RecordKind]}
              {r.provider && ` · ${r.provider}`}
              {r.hours > 0 && ` · ${r.hours} h`}
              {r.scheme && ` · ${SCHEME_NAMES[r.scheme]}`}
              {r.expiresAt && ` · valid until ${fmtDate(r.expiresAt)}`}
            </span>
          </>
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select name="kind" label="Type" options={[["TRAINING", "Training"], ["INDUCTION", "Induction"]]} />
          <Input name="title" label="Course or subject" required className="sm:col-span-2" placeholder="ISO 9001:2015 lead auditor (CQI/IRCA)" />
          <Input name="date" label="Completed" type="date" required />
          <Input name="provider" label="Provider" />
          <Input name="hours" label="Hours" type="number" />
          <Select name="scheme" label="Standard" options={[["", "Not specific"], ...Object.entries(SCHEME_NAMES)]} />
          <Input name="expiresAt" label="Valid until" type="date" help="For certificates that lapse." />
        </div>
      </RecordPanel>

      <RecordPanel
        title="Witness assessments"
        hint="An auditor observed on site by a qualified assessor (ISO 17021-1 §7.2.10). An unsatisfactory witness does not count."
        records={of("WITNESS")}
        editable={editable}
        userId={user.id}
        row={(r) => (
          <>
            <Tag pen={OUTCOME_PEN[r.outcome] ?? "muted"}>{WITNESS_OUTCOMES[r.outcome as keyof typeof WITNESS_OUTCOMES] ?? r.outcome}</Tag>
            <span className="ml-2 font-medium">{r.title}</span>
            <span className="help ml-2">
              {r.assessor && `witnessed by ${r.assessor.name}`}
              {r.scheme && ` · ${SCHEME_NAMES[r.scheme]}`}
              {r.iafCode && ` · IAF ${r.iafCode}`}
            </span>
          </>
        )}
      >
        <input type="hidden" name="kind" value="WITNESS" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input name="date" label="Date" type="date" required />
          <Select name="assessorId" label="Witnessed by" options={[["", "Choose"], ...assessors.map((s) => [s.id, s.name] as [string, string])]} />
          <Select name="outcome" label="Outcome" options={Object.entries(WITNESS_OUTCOMES)} />
          <Select
            name="auditEventId"
            label="Audit witnessed"
            className="sm:col-span-3"
            options={[["", "Not one of ours / not linked"], ...visits.map((v) => [v.id, `${v.label} (${TEAM_ROLES[v.role as keyof typeof TEAM_ROLES] ?? v.role})`] as [string, string])]}
          />
          <Input name="title" label="Title" placeholder="Stage 2 witness, ISO 9001" />
          <Select name="scheme" label="Standard" options={[["", "—"], ...Object.entries(SCHEME_NAMES)]} />
          <Select name="iafCode" label="IAF code" options={[["", "—"], ...Object.keys(IAF_CODES).map((c) => [c, `IAF ${c}`] as [string, string])]} />
        </div>
      </RecordPanel>

      <RecordPanel
        title="Performance evaluations"
        hint="Periodic evaluation drawing on audit reports, technical review feedback, client feedback and complaints."
        records={of("EVALUATION")}
        editable={editable}
        userId={user.id}
        row={(r) => (
          <>
            <span className="num font-semibold">{r.rating}/5</span>
            <span className="ml-2 font-medium">{RATINGS[r.rating ?? 0] ?? ""}</span>
            <span className="help ml-2">
              {r.title !== "Performance evaluation" && r.title}
              {r.assessor && ` · by ${r.assessor.name}`}
            </span>
          </>
        )}
      >
        <input type="hidden" name="kind" value="EVALUATION" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input name="date" label="Date" type="date" required />
          <Select name="rating" label="Rating" options={Object.entries(RATINGS).reverse()} />
          <Select name="assessorId" label="Evaluated by" options={[["", "Choose"], ...assessors.map((s) => [s.id, s.name] as [string, string])]} />
          <Input name="title" label="Basis" className="sm:col-span-3" placeholder="Annual review: 6 audits, TR feedback, no complaints" />
        </div>
      </RecordPanel>
    </div>
  );
}

/** One kind of evidence: the list, newest first, and its add form behind a disclosure. */
function RecordPanel({
  title,
  hint,
  records,
  row,
  editable,
  userId,
  children,
}: {
  title: string;
  hint: string;
  records: Rec[];
  row: (r: Rec) => React.ReactNode;
  editable: boolean;
  userId: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">{title}</h2>
      </div>
      <p className="max-w-prose px-5 pb-4 text-sm text-on-surface-variant sm:px-6">{hint}</p>
      {records.length === 0 ? (
        <Empty>Nothing recorded.</Empty>
      ) : (
        <ul className="divide-y divide-outline-variant border-t border-outline-variant">
          {records.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
              <span className="num w-24 shrink-0 text-sm text-muted">{fmtDate(r.date)}</span>
              <div className="min-w-0 flex-1 text-sm">
                {row(r)}
                {r.notes && <p className="help mt-1">{r.notes}</p>}
              </div>
              {editable && (
                <ActionForm action={removeCompetenceRecord.bind(null, userId, r.id)} success="Removed">
                  <ConfirmSubmit message={`Remove "${r.title}" from this file?`} className="btn-text btn-sm">
                    Remove
                  </ConfirmSubmit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <details className="border-t border-outline-variant">
          <summary className="cursor-pointer list-none px-5 py-4 text-sm font-medium text-primary sm:px-6">+ Add</summary>
          <ActionForm action={addCompetenceRecord.bind(null, userId)} success="Recorded" className="space-y-3 px-5 pb-5 sm:px-6">
            {children}
            <div>
              <label className="label" htmlFor={`notes-${title}`}>
                Notes
              </label>
              <textarea id={`notes-${title}`} name="notes" rows={2} className="input" />
            </div>
            <div className="flex justify-end">
              <Submit busyText="Saving…">Save</Submit>
            </div>
          </ActionForm>
        </details>
      )}
    </section>
  );
}

function Input({ name, label, type = "text", required, placeholder, help, className = "" }: { name: string; label: string; type?: string; required?: boolean; placeholder?: string; help?: string; className?: string }) {
  return (
    <div className={className}>
      <label className="label">
        {label}
        <input name={name} type={type} required={required} placeholder={placeholder} step={type === "number" ? "any" : undefined} className={`input mt-1 ${type === "number" ? "num" : ""}`} />
      </label>
      {help && <p className="help">{help}</p>}
    </div>
  );
}

function Select({ name, label, options, className = "" }: { name: string; label: string; options: [string, string][]; className?: string }) {
  return (
    <div className={className}>
      <label className="label">
        {label}
        <select name={name} className="input mt-1">
          {options.map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
