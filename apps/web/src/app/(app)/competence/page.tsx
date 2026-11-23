import Link from "next/link";
import { api, type Data } from "@/lib/api";
import type { CompetenceService } from "api/staff/competence.service";
import { FUNCTIONS, IAF_CODES, isAssessed, STANDINGS } from "@iinone/core/competence";
import { ROLES, SCHEME_NAMES } from "@iinone/core/domain";
import { Empty, fmtDate, PageHeader, Stat, StatRow, Tag, type Pen } from "@/components/ui";

export const metadata = { title: "Competence" };

const STANDING_PEN: Record<string, Pen> = { OK: "green", DUE: "amber", ACTION: "red" };

/**
 * Everyone who audits, reviews or decides, and whether their file is in order
 * (ISO 17021-1 §7.1, §7.2). The finder on top answers the question a scheme
 * manager actually asks: who may I send to this client?
 */
export default async function CompetencePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const scheme = one("scheme");
  const code = one("code");
  const fn = one("fn") || "AUDIT";
  const show = one("show");
  const qs = new URLSearchParams({ ...(scheme ? { scheme } : {}), ...(code ? { code } : {}), fn }).toString();
  const { people, intervals } = await api<Data<CompetenceService["register"]>>(`/competence?${qs}`);

  const assessed = people.filter((p) => isAssessed(p.roles));
  const asking = Boolean(scheme && code);
  const action = assessed.filter((p) => p.standing === "ACTION").length;
  const due = assessed.filter((p) => p.standing === "DUE").length;
  const witnessDue = assessed.filter((p) => p.flags.some((f) => /witness/i.test(f.text))).length;

  let rows = show === "all" ? people : assessed;
  if (asking) rows = rows.filter((p) => p.qualified);
  if (show === "action") rows = assessed.filter((p) => p.standing !== "OK");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="ISO 17021-1 §7"
        title="Competence"
        lead={`IAF code allocation, induction, training, witness assessments and performance evaluation. Witnessed every ${intervals.witnessMonths} months, evaluated every ${intervals.evaluationMonths}.`}
      />

      <StatRow>
        <Stat label="Assessed people" value={String(assessed.length)} note="Auditors, reviewers, decision makers" />
        <Stat label="Action needed" value={String(action)} note="Missing or lapsed evidence" tone={action ? "alert" : undefined} />
        <Stat label="Due soon" value={String(due)} note="Within 60 days" />
        <Stat label="Witness due or missing" value={String(witnessDue)} note="Auditors to observe on site" tone={witnessDue ? "alert" : undefined} />
      </StatRow>

      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Find a competent person</h2>
        </div>
        <form className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-4 sm:items-end sm:px-6" method="get">
          <div>
            <label className="label" htmlFor="f-scheme">
              Standard
            </label>
            <select id="f-scheme" name="scheme" className="input" defaultValue={scheme}>
              <option value="">Any</option>
              {Object.entries(SCHEME_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-code">
              IAF code
            </label>
            <select id="f-code" name="code" className="input" defaultValue={code}>
              <option value="">Any</option>
              {Object.entries(IAF_CODES).map(([k, v]) => (
                <option key={k} value={k}>
                  {k} · {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-fn">
              To
            </label>
            <select id="f-fn" name="fn" className="input" defaultValue={fn}>
              {Object.entries(FUNCTIONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button className="btn flex-1" type="submit">
              Find
            </button>
            {(asking || show) && (
              <Link href="/competence" className="btn btn-quiet">
                Clear
              </Link>
            )}
          </div>
          {(scheme || code) && !asking && <p className="help sm:col-span-4">Pick both a standard and an IAF code to filter.</p>}
        </form>
      </section>

      <section className="panel">
        <div className="panel-head flex-wrap gap-2">
          <h2 className="panel-title">
            {asking ? `Allocated ${SCHEME_NAMES[scheme]} · IAF ${code} for ${FUNCTIONS[fn as keyof typeof FUNCTIONS].toLowerCase()}` : "Register"}
          </h2>
          {!asking && (
            <nav className="flex flex-wrap gap-1" aria-label="Filter">
              {[
                ["", "Assessed"],
                ["action", "Needs attention"],
                ["all", "All staff"],
              ].map(([k, label]) => (
                <Link key={k} href={k ? `/competence?show=${k}` : "/competence"} className={`btn btn-sm ${show === k ? "" : "btn-quiet"}`}>
                  {label}
                </Link>
              ))}
            </nav>
          )}
        </div>
        {rows.length === 0 ? (
          <Empty>
            {asking
              ? "Nobody holds this allocation. Allocate the code from a person's file, or bring in a technical expert who does."
              : "Nobody here. Give people the Auditor, Technical Reviewer or Decision Maker role in Settings › People."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Standards</th>
                  <th scope="col">IAF codes</th>
                  <th scope="col">Inducted</th>
                  <th scope="col">Last witnessed</th>
                  <th scope="col">Last evaluated</th>
                  <th scope="col">Standing</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/competence/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      <p className="help mt-0.5">{p.roles.filter((r) => r !== "CLIENT").map((r) => ROLES[r]).join(" · ") || "No role"}</p>
                    </td>
                    <td className="text-sm">
                      {p.competences
                        .split(",")
                        .filter(Boolean)
                        .map((s) => SCHEME_NAMES[s] ?? s)
                        .join(", ") || <span className="text-faint">—</span>}
                    </td>
                    <td className="num text-sm">{p.codes.length ? p.codes.join(", ") : <span className="text-faint">None</span>}</td>
                    <td>{p.inducted ? <Tag pen="green">Yes</Tag> : <Tag pen="red">No</Tag>}</td>
                    <td className="num whitespace-nowrap">{p.lastWitness ? fmtDate(p.lastWitness) : <span className="text-faint">Never</span>}</td>
                    <td className="num whitespace-nowrap">{p.lastEvaluation ? fmtDate(p.lastEvaluation) : <span className="text-faint">Never</span>}</td>
                    <td className="max-w-xs">
                      {isAssessed(p.roles) ? (
                        <>
                          <Tag pen={STANDING_PEN[p.standing]}>{STANDINGS[p.standing]}</Tag>
                          {p.flags[0] && (
                            <p className="help mt-1">
                              {p.flags[0].text}
                              {p.flags.length > 1 && ` +${p.flags.length - 1} more`}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-faint">Not assessed</span>
                      )}
                    </td>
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
