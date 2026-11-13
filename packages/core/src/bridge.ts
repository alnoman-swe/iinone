import type { AuditInput } from "./manday/types.ts";
import type { FormData } from "./forms.ts";

/**
 * The seam between documents and the rest of the CRM.
 *
 * Templates are edited in the app, so nothing here can assume a question
 * exists. Every function below reads a well-known field id *if the template
 * still has it* and does nothing otherwise. The ids are listed in
 * `KNOWN_FIELDS` so the builder can badge them: rename one and the link is
 * broken, and the author should see that before they publish.
 *
 * Pure. No Prisma, no React.
 */

/** Field ids the CRM reads or writes, and what for. Shown in the builder. */
export const KNOWN_FIELDS: Record<string, string> = {
  legalName: "Prefilled from the client record",
  country: "Prefilled from the client record",
  address: "Prefilled from the client record",
  contactName: "Prefilled from the client record",
  contactEmail: "Prefilled from the client record",
  contactPhone: "Prefilled from the client record",
  naceCode: "Prefilled from the client record",
  standards: "Prefilled from the cycle; written back to the cycle on submit",
  integrated: "Suggests the combined-audit setting on the APR",
  scopeStatement: "Written to the cycle on submit; appears on the certificate",
  effectiveEmployees: "Suggests the effective headcount on the APR",
  shiftCount: "Suggests the shift count on the APR",
  shiftsIdentical: "Suggests the identical-shifts setting on the APR",
  haccpStudies: "Suggests the HACCP study count on the APR (ISO 22000)",
  interpreterNeeded: "Suggests the interpreter uplift on the APR",
  designInScope: "Suggests the design & development uplift on the APR",
  remotePossible: "Suggests the remote / ICT reduction on the APR",
  previouslyCertified: "Suggests the mature-system reduction on the APR",
  enforcementAction: "Suggests the highly-regulated uplift on the APR",
  auditType: "Prefilled from the audit visit",
  auditDates: "Prefilled from the audit visit",
  sitesVisited: "Prefilled from the audit visit's site sample",
  team: "Prefilled from the audit team",
  leadAuditor: "Prefilled from the audit team",
  reportDate: "Prefilled with today's date",
  objectives: "Prefilled with the four objectives ISO 17021-1 §9.2.1.2 requires",
  scope: "Prefilled from the certification scope and the visit's sites",
  criteria: "Prefilled from the standards in scope",
  schedule: "Prefilled from the visit's logged audit days",
  planner: "Prefilled from the audit team",
};

// ---------------------------------------------------------------- prefill

export type OrgLike = {
  name: string;
  country: string;
  address: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  naceCode: string;
};

const schemesOf = (json: string): string[] =>
  (JSON.parse(json || "[]") as { scheme: string }[]).map((s) => s.scheme);

/** A blank application starts from what the CRM already holds. */
export function prefillApplication(org: OrgLike, schemesJson: string): FormData {
  return {
    legalName: org.name,
    country: org.country,
    address: org.address,
    contactName: org.contactName,
    contactEmail: org.contactEmail,
    contactPhone: org.contactPhone,
    naceCode: org.naceCode,
    standards: schemesOf(schemesJson),
  };
}

export type VisitLike = {
  type: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  sampledSiteIds: string;
  team: { role: string; user: { name: string } }[];
};

const AUDIT_TYPE_LABEL: Record<string, string> = {
  STAGE1: "Stage 1",
  STAGE2: "Stage 2",
  SURVEILLANCE: "Surveillance",
  RECERTIFICATION: "Recertification",
  SPECIAL: "Special",
};

const TEAM_ROLE_LABEL: Record<string, string> = {
  TEAM_LEADER: "Team leader",
  AUDITOR: "Auditor",
  TECHNICAL_EXPERT: "Technical expert",
  OBSERVER: "Observer",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

const dateRange = (from: Date | null, to: Date | null) => {
  if (!from) return "";
  // Audit dates are calendar dates (UTC midnight): read them in UTC, never the server's zone.
  const f = from.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (!to || iso(to) === iso(from)) return f;
  return `${from.toLocaleDateString("en-GB", { day: "numeric", timeZone: "UTC" })}–${to.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
};

/** A blank audit report starts from the visit it documents. */
export function prefillAuditReport(
  visit: VisitLike,
  schemeNames: string[],
  sites: { id: string; name: string; employees: number }[],
  /** The office's calendar date (`todayIn(bodyZone)`): the report is dated where it is written. */
  today: Date,
): FormData {
  const start = visit.actualStart ?? visit.plannedStart;
  const end = visit.actualEnd ?? visit.plannedEnd;
  const sampled = new Set(visit.sampledSiteIds.split(",").filter(Boolean));
  const visited = sites.filter((s) => sampled.size === 0 || sampled.has(s.id));
  const leader = visit.team.find((t) => t.role === "TEAM_LEADER");

  return {
    auditType: AUDIT_TYPE_LABEL[visit.type] ?? visit.type,
    auditDates: dateRange(start, end),
    standards: schemeNames.join(" and "),
    sitesVisited: visited.map((s) => ({
      site: s.name,
      date: start ? iso(start) : "",
      employees: s.employees,
    })),
    team: visit.team.map((t) => ({
      name: t.user.name,
      role: TEAM_ROLE_LABEL[t.role] ?? t.role,
      areas: "",
    })),
    leadAuditor: leader?.user.name ?? "",
    reportDate: iso(today),
  };
}

/** ISO 17021-1 §9.2.1.2 a)–d), worded for the client who reads the plan. */
export const AUDIT_OBJECTIVES = [
  "Determine the conformity of the management system, or parts of it, with the audit criteria.",
  "Determine the ability of the management system to ensure the organisation meets applicable statutory, regulatory and contractual requirements. (This is not a legal compliance audit.)",
  "Determine the effectiveness of the management system in ensuring the organisation can reasonably expect to achieve its specified objectives.",
  "As applicable, identify areas for potential improvement of the management system.",
];

/** A blank audit plan starts from the visit it plans: days, sites, team, scope. */
export function prefillAuditPlan(
  visit: VisitLike & { days?: { date: Date; siteId: string | null }[] },
  schemeNames: string[],
  sites: { id: string; name: string; employees: number }[],
  scopeStatement: string,
): FormData {
  // A plan carries no report date, so the date passed here is never read.
  const base = prefillAuditReport(visit, schemeNames, sites, new Date(0));
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const visited = (base.sitesVisited as { site: string }[]).map((s) => s.site);
  const leader = visit.team.find((t) => t.role === "TEAM_LEADER");
  return {
    auditType: base.auditType,
    auditDates: base.auditDates,
    standards: base.standards,
    auditMode: schemeNames.length > 1 ? "Combined" : "Single standard",
    language: "English",
    objectives: AUDIT_OBJECTIVES.map((o, i) => `${String.fromCharCode(97 + i)}) ${o}`).join("\n"),
    scope: [scopeStatement, visited.length ? `Sites: ${visited.join(", ")}.` : ""].filter(Boolean).join("\n"),
    criteria: [
      ...schemeNames.map((n) => `${n} requirements.`),
      "The organisation's own documented management system processes and procedures.",
    ].join("\n"),
    schedule: (visit.days ?? []).map((d) => ({
      date: iso(d.date),
      time: "",
      site: d.siteId ? (siteName.get(d.siteId) ?? "") : "Remote",
      process: "",
      auditor: "",
      auditee: "",
    })),
    team: base.team,
    planner: leader?.user.name ?? "",
  };
}

// -------------------------------------------------------------- writeback

/**
 * What a submitted application tells the cycle. Only fills what is blank or
 * plainly stale: the scope statement is drafted by the client and refined at
 * review, so an existing one is never overwritten.
 */
export function applicationToCycle(
  data: FormData,
  cycle: { scopeStatement: string; schemes: string },
): { scopeStatement?: string; schemes?: string } {
  const patch: { scopeStatement?: string; schemes?: string } = {};

  const scope = typeof data.scopeStatement === "string" ? data.scopeStatement.trim() : "";
  if (scope && !cycle.scopeStatement.trim()) patch.scopeStatement = scope;

  if (Array.isArray(data.standards) && data.standards.length > 0) {
    const existing = JSON.parse(cycle.schemes || "[]") as { scheme: string }[];
    const keep = new Map(existing.map((s) => [s.scheme, s]));
    const next = (data.standards as string[]).map((scheme) => keep.get(scheme) ?? { scheme });
    const same =
      next.length === existing.length && next.every((s, i) => s.scheme === existing[i]?.scheme);
    if (!same) patch.schemes = JSON.stringify(next);
  }
  return patch;
}

// ------------------------------------------------------------ suggestions

export type AprSuggestion = {
  id: string;
  label: string;
  /** Why the application implies it — quoted back so the reviewer can disagree. */
  because: string;
  apply: (input: AuditInput) => AuditInput;
  /** True when the current input already reflects it, so it need not be shown. */
  applied: (input: AuditInput) => boolean;
};

const yes = (v: unknown) => v === "Yes" || v === true;
const num = (v: unknown) => (typeof v === "number" ? v : Number(v));

const withAdjustment = (code: string) => (i: AuditInput) =>
  i.adjustments.includes(code) ? i : { ...i, adjustments: [...i.adjustments, code] };

/**
 * What the application says the programme should look like. Suggestions, not
 * writes: the scheme manager is the one accountable for the duration under
 * IAF MD 5, so each one is offered with its reason and applied by a click.
 */
export function suggestApr(data: FormData, headcount: number): AprSuggestion[] {
  const out: AprSuggestion[] = [];

  const fte = num(data.effectiveEmployees);
  if (Number.isFinite(fte) && fte > 0 && fte !== headcount) {
    out.push({
      id: "effective",
      label: `Effective personnel ${fte} (sites total ${headcount})`,
      because: `The application declares ${fte} effective employees within scope against a site headcount of ${headcount}.`,
      apply: (i) => ({
        ...i,
        effectiveEmployees: {
          value: fte,
          justification: `Effective employees declared on the application (${fte} FTE of ${headcount} headcount).`,
        },
      }),
      applied: (i) => i.effectiveEmployees?.value === fte,
    });
  }

  const shifts = num(data.shiftCount);
  if (Number.isFinite(shifts) && shifts >= 1) {
    const identical = data.shiftsIdentical === undefined ? true : yes(data.shiftsIdentical);
    out.push({
      id: "shifts",
      label: `${shifts} shift${shifts === 1 ? "" : "s"}${shifts > 1 ? (identical ? ", identical" : ", not identical") : ""}`,
      because: `The application declares ${shifts} shift(s)${shifts > 1 ? ` and says the shifts are ${identical ? "" : "not "}identical` : ""}.`,
      apply: (i) => ({ ...i, shifts: { count: shifts, identical } }),
      applied: (i) => i.shifts.count === shifts && i.shifts.identical === identical,
    });
  }

  const haccp = num(data.haccpStudies);
  if (Number.isFinite(haccp) && haccp >= 1) {
    out.push({
      id: "haccp",
      label: `${haccp} HACCP stud${haccp === 1 ? "y" : "ies"}`,
      because: `The application declares ${haccp} distinct HACCP studies.`,
      apply: (i) => ({
        ...i,
        schemes: i.schemes.map((s) => (s.scheme === "ISO22000" ? { ...s, haccpStudies: haccp } : s)),
      }),
      applied: (i) =>
        !i.schemes.some((s) => s.scheme === "ISO22000") ||
        i.schemes.some((s) => s.scheme === "ISO22000" && (s.haccpStudies ?? 1) === haccp),
    });
  }

  if (data.integrated !== undefined && Array.isArray(data.standards) && data.standards.length > 1) {
    const want = yes(data.integrated);
    out.push({
      id: "integrated",
      label: want ? "Combined (integrated) audit" : "Separate audits, not integrated",
      because: `The client ${want ? "requested" : "did not request"} a combined audit of the standards applied for.`,
      apply: (i) => ({ ...i, integrated: want }),
      applied: (i) => i.integrated === want,
    });
  }

  const flags: [key: string, code: string, label: string, because: string][] = [
    ["interpreterNeeded", "LANGUAGES", "Interpreters required (+20%)", "The application says an interpreter will be required on site."],
    ["designInScope", "DESIGN_ACTIVITY", "Design & development in scope (+10%)", "The application places design and development within scope."],
    ["enforcementAction", "REGULATED", "Highly regulated (+15%)", "The application declares enforcement action in the last three years."],
    ["remotePossible", "REMOTE_ICT", "Part audited remotely (−10%)", "The application says part of the audit can be conducted remotely."],
    ["previouslyCertified", "MATURE_SYSTEM", "Mature system (−10%)", "The application says the organisation is currently or previously certified."],
  ];
  for (const [key, code, label, because] of flags) {
    if (yes(data[key]))
      out.push({
        id: code,
        label,
        because,
        apply: withAdjustment(code),
        applied: (i) => i.adjustments.includes(code),
      });
  }

  return out;
}

/** Templates in this category are filled once per audit visit, not once per cycle. */
export const isPerVisit = (category: string) => category === "AUDIT";
