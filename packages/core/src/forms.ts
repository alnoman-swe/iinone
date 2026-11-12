export const FIELD_TYPES = {
  text: "Short text",
  textarea: "Long text",
  richtext: "Formatted prose",
  number: "Number",
  date: "Date",
  select: "Choose one",
  multiselect: "Choose several",
  boolean: "Confirmation",
  table: "Repeating table",
  static: "Guidance note",
} as const;

export type FieldType = keyof typeof FIELD_TYPES;

export type Condition = { field: string; in: (string | number | boolean)[] };

export type Column = { id: string; label: string; type: "text" | "number" | "date" };

export type Field = {
  id: string;
  label: string;
  type: FieldType;
  required?: boolean;
  help?: string;
  options?: string[];
  unit?: string;
  /** Columns for a repeating table. */
  columns?: Column[];
  /** Body text for a guidance note. */
  body?: string;
  /** Shown only when the referenced field holds one of these values. */
  visibleWhen?: Condition;
};

export type Section = { id: string; title: string; intro?: string; fields: Field[] };

export type FormSchema = { version: string; title: string; sections: Section[] };

export type FormData = Record<string, unknown>;

/** Display-only blocks are never answered, so they never gate completeness. */
export const isInput = (f: Field) => f.type !== "static";

const empty = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** A multiselect satisfies a condition if any selected value matches. */
export function visible(field: Field, data: FormData): boolean {
  const c = field.visibleWhen;
  if (!c) return true;
  const v = data[c.field];
  return Array.isArray(v) ? v.some((x) => c.in.includes(x as string)) : c.in.includes(v as string);
}

export function visibleFields(schema: FormSchema, data: FormData): Field[] {
  return schema.sections.flatMap((s) => s.fields.filter((f) => visible(f, data)));
}

export function missingFields(schema: FormSchema, data: FormData): Field[] {
  return visibleFields(schema, data).filter(
    (f) => isInput(f) && f.required && empty(data[f.id]),
  );
}

/** A blank template, ready for the builder. */
export const emptySchema = (title: string): FormSchema => ({
  version: "1",
  title,
  sections: [{ id: "section-1", title: "Section 1", fields: [] }],
});

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "field";

/** Make an id unique within a schema by suffixing a counter. */
export function uniqueId(schema: FormSchema, base: string): string {
  const taken = new Set(schema.sections.flatMap((s) => s.fields.map((f) => f.id)));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/*
  Builder edits. Pure on purpose: the builder keeps an undo stack of schema
  snapshots, so an edit that mutated would rewrite history behind it.
*/

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Move a question into `sectionId` at `index` (end when omitted), across sections or within one. */
export function moveField(schema: FormSchema, fieldId: string, sectionId: string, index?: number): FormSchema {
  const from = schema.sections.find((s) => s.fields.some((f) => f.id === fieldId));
  const field = from?.fields.find((f) => f.id === fieldId);
  if (!from || !field || !schema.sections.some((s) => s.id === sectionId)) return schema;
  return {
    ...schema,
    sections: schema.sections.map((s) => {
      const fields = s.id === from.id ? s.fields.filter((f) => f.id !== fieldId) : s.fields;
      if (s.id !== sectionId) return s.id === from.id ? { ...s, fields } : s;
      const at = Math.min(index ?? fields.length, fields.length);
      return { ...s, fields: [...fields.slice(0, at), field, ...fields.slice(at)] };
    }),
  };
}

export function completeness(schema: FormSchema, data: FormData): number {
  const required = visibleFields(schema, data).filter((f) => isInput(f) && f.required);
  if (required.length === 0) return 100;
  const done = required.length - missingFields(schema, data).length;
  return Math.round((done / required.length) * 100);
}

/*
  ============================================================================
  Template lint
  ============================================================================
  A template is edited by staff, not by a developer, so the mistakes a compiler
  would catch have to be caught here: a question whose reveal rule points at a
  deleted question, a "choose one" with nothing to choose, a table with no
  columns. Errors stop publishing; warnings are shown and let through.
*/

export type LintIssue = {
  level: "error" | "warning";
  fieldId?: string;
  sectionId: string;
  message: string;
};

export function lintSchema(schema: FormSchema): LintIssue[] {
  const issues: LintIssue[] = [];
  const all = schema.sections.flatMap((s) => s.fields.map((f) => ({ f, s })));
  const byId = new Map<string, Field>();
  const seen = new Set<string>();

  if (schema.sections.length === 0)
    issues.push({ level: "error", sectionId: "", message: "The template has no sections." });

  for (const { f, s } of all) {
    if (seen.has(f.id))
      issues.push({ level: "error", fieldId: f.id, sectionId: s.id, message: `Duplicate question id “${f.id}”.` });
    seen.add(f.id);
    byId.set(f.id, f);
  }

  for (const s of schema.sections) {
    if (!s.title.trim())
      issues.push({ level: "warning", sectionId: s.id, message: "A section has no title." });
    if (s.fields.length === 0)
      issues.push({ level: "warning", sectionId: s.id, message: `“${s.title}” has no questions.` });

    for (const f of s.fields) {
      const at = { fieldId: f.id, sectionId: s.id };
      if (!f.label.trim())
        issues.push({ level: "error", ...at, message: "A question has no wording." });
      if ((f.type === "select" || f.type === "multiselect") && !(f.options?.length))
        issues.push({ level: "error", ...at, message: `“${f.label}” offers no choices.` });
      if (f.type === "table" && !(f.columns?.length))
        issues.push({ level: "error", ...at, message: `“${f.label}” is a table with no columns.` });
      if (f.type === "static" && !f.body?.trim())
        issues.push({ level: "warning", ...at, message: `Guidance note “${f.label}” is empty.` });

      const c = f.visibleWhen;
      if (c) {
        const source = byId.get(c.field);
        if (!source)
          issues.push({ level: "error", ...at, message: `“${f.label}” is revealed by a question that no longer exists.` });
        else if (source.id === f.id)
          issues.push({ level: "error", ...at, message: `“${f.label}” cannot be revealed by itself.` });
        else if (c.in.length === 0)
          issues.push({ level: "error", ...at, message: `“${f.label}” has a reveal rule with no values, so it would never show.` });
        else if (source.options && !c.in.every((v) => source.options!.includes(String(v))))
          issues.push({
            level: "warning",
            ...at,
            message: `“${f.label}” waits for a value “${source.label}” does not offer.`,
          });
      }
    }
  }
  return issues;
}

export const hasErrors = (issues: LintIssue[]) => issues.some((i) => i.level === "error");

/**
 * "2026.1" → "2026.2", "3" → "4", "v1-draft" → "v1-draft.2". Raised for the
 * author when a template already in use is republished without a new version,
 * so records can always say which wording they were completed under.
 */
export function bumpVersion(v: string): string {
  const m = /^(.*?)(\d+)$/.exec(v.trim());
  return m ? `${m[1]}${Number(m[2]) + 1}` : `${v.trim() || "1"}.2`;
}

export function sectionProgress(schema: FormSchema, data: FormData) {
  return schema.sections.map((s) => {
    const fields = s.fields.filter((f) => visible(f, data));
    const required = fields.filter((f) => isInput(f) && f.required);
    const done = required.filter((f) => !empty(data[f.id])).length;
    return {
      id: s.id,
      title: s.title,
      total: required.length,
      done,
      complete: done === required.length,
      shown: fields.length,
    };
  });
}

const YES_NO = ["Yes", "No"];

/**
 * Seed templates only. Once seeded, these live in the database and are edited in
 * the builder — nothing in the running app reads these constants.
 */
export const AUDIT_REPORT_FORM: FormSchema = {
  version: "2026.1",
  title: "Audit Report",
  sections: [
    {
      id: "details",
      title: "1. Audit details",
      fields: [
        {
          id: "auditType",
          label: "Audit type",
          type: "select",
          required: true,
          options: ["Stage 1", "Stage 2", "Surveillance", "Recertification", "Special"],
        },
        { id: "auditDates", label: "Audit dates", type: "text", required: true },
        { id: "standards", label: "Standards audited", type: "text", required: true },
        {
          id: "sitesVisited",
          label: "Sites visited",
          type: "table",
          required: true,
          columns: [
            { id: "site", label: "Site", type: "text" },
            { id: "date", label: "Date", type: "date" },
            { id: "employees", label: "Employees", type: "number" },
          ],
        },
      ],
    },
    {
      id: "team",
      title: "2. Audit team and programme",
      fields: [
        {
          id: "team",
          label: "Audit team",
          type: "table",
          required: true,
          columns: [
            { id: "name", label: "Name", type: "text" },
            { id: "role", label: "Role", type: "text" },
            { id: "areas", label: "Areas covered", type: "text" },
          ],
        },
        {
          id: "plan",
          label: "Audit plan as executed",
          type: "table",
          columns: [
            { id: "time", label: "Time", type: "text" },
            { id: "process", label: "Process", type: "text" },
            { id: "auditee", label: "Auditee", type: "text" },
            { id: "auditor", label: "Auditor", type: "text" },
          ],
        },
      ],
    },
    {
      id: "summary",
      title: "3. Summary",
      fields: [
        {
          id: "guidance",
          label: "Before you write",
          type: "static",
          body: "Write for the certification decision maker, who was not there. State what was seen, where, and why it matters. Findings themselves are raised on the Audits tab and tracked to closure — do not retype them here.",
        },
        {
          id: "executiveSummary",
          label: "Executive summary",
          type: "richtext",
          required: true,
          help: "Use **bold**, *italic*, # headings and - bullets. It renders as formatted prose in the document.",
        },
        { id: "effectiveness", label: "Effectiveness of the management system", type: "richtext", required: true },
        { id: "internalAudit", label: "Internal audit and management review", type: "richtext" },
        { id: "changes", label: "Changes since the last audit", type: "richtext" },
      ],
    },
    {
      id: "marks",
      title: "4. Use of certification marks",
      fields: [
        { id: "marksUsed", label: "Are certification marks in use?", type: "select", options: YES_NO, required: true },
        {
          id: "marksCorrect",
          label: "Were they used correctly?",
          type: "select",
          options: YES_NO,
          required: true,
          visibleWhen: { field: "marksUsed", in: ["Yes"] },
        },
        {
          id: "marksDetail",
          label: "Where the marks were seen and any issues",
          type: "textarea",
          visibleWhen: { field: "marksUsed", in: ["Yes"] },
        },
      ],
    },
    {
      id: "conclusion",
      title: "5. Conclusion",
      fields: [
        {
          id: "recommendation",
          label: "Recommendation",
          type: "select",
          required: true,
          options: [
            "Recommend certification",
            "Recommend certification once findings are closed",
            "Recommend continued certification",
            "Do not recommend — further audit required",
          ],
        },
        { id: "rationale", label: "Rationale", type: "richtext", required: true },
        { id: "nextAuditFocus", label: "Focus for the next audit", type: "richtext" },
        { id: "leadAuditor", label: "Team leader", type: "text", required: true },
        { id: "reportDate", label: "Report date", type: "date", required: true },
      ],
    },
  ],
};

/**
 * The audit plan: written before each audit, sent to the client and agreed in
 * advance (ISO 17021-1 §9.2.3). Not the audit programme — the APR says which
 * audits happen across three years; this says what one visit will do.
 */
export const AUDIT_PLAN_FORM: FormSchema = {
  version: "2026.1",
  title: "Audit Plan",
  sections: [
    {
      id: "details",
      title: "1. The audit",
      fields: [
        {
          id: "auditType",
          label: "Audit type",
          type: "select",
          required: true,
          options: ["Stage 1", "Stage 2", "Surveillance", "Recertification", "Special"],
        },
        { id: "auditDates", label: "Audit dates", type: "text", required: true },
        { id: "standards", label: "Standards audited against", type: "text", required: true },
        {
          id: "auditMode",
          label: "Combined, integrated or joint",
          type: "select",
          required: true,
          options: ["Single standard", "Combined", "Integrated", "Joint"],
        },
        { id: "language", label: "Language of the audit", type: "text", required: true },
      ],
    },
    {
      id: "purpose",
      title: "2. Objectives, scope and criteria",
      intro: "§9.2.1: the objectives are set by the certification body; scope and criteria are agreed with the client.",
      fields: [
        {
          id: "objectives",
          label: "Audit objectives",
          type: "textarea",
          required: true,
          help: "The four mandatory objectives are filled in. Add any specific to this visit.",
        },
        {
          id: "scope",
          label: "Audit scope",
          type: "textarea",
          required: true,
          help: "Sites, organisational units, activities and processes this visit covers.",
        },
        {
          id: "criteria",
          label: "Audit criteria",
          type: "textarea",
          required: true,
        },
      ],
    },
    {
      id: "schedule",
      title: "3. Timetable",
      fields: [
        {
          id: "schedule",
          label: "When, where and what",
          type: "table",
          required: true,
          columns: [
            { id: "date", label: "Date", type: "date" },
            { id: "time", label: "Time", type: "text" },
            { id: "site", label: "Site or remote", type: "text" },
            { id: "process", label: "Process or area", type: "text" },
            { id: "auditor", label: "Auditor", type: "text" },
            { id: "auditee", label: "Auditee", type: "text" },
          ],
        },
        { id: "openingMeeting", label: "Opening meeting", type: "text", required: true, help: "Date, time and place." },
        { id: "closingMeeting", label: "Closing meeting", type: "text", required: true, help: "Date, time and place." },
      ],
    },
    {
      id: "people",
      title: "4. Audit team and accompanying persons",
      fields: [
        {
          id: "team",
          label: "Audit team",
          type: "table",
          required: true,
          columns: [
            { id: "name", label: "Name", type: "text" },
            { id: "role", label: "Role", type: "text" },
            { id: "areas", label: "Areas covered", type: "text" },
          ],
        },
        {
          id: "accompanying",
          label: "Observers, guides, interpreters",
          type: "table",
          help: "§9.2.2.2: observers are agreed with the client before the audit; guides are named by the client.",
          columns: [
            { id: "name", label: "Name", type: "text" },
            { id: "role", label: "Role", type: "text" },
            { id: "reason", label: "Why they attend", type: "text" },
          ],
        },
        {
          id: "objectionNote",
          label: "Your right to object",
          type: "static",
          body: "You may object to the appointment of any member of the audit team. Use the Object button in your portal before the audit, with your reason, and we will consider it and reconstitute the team where the objection is valid (ISO 17021-1 §9.2.3.5).",
        },
      ],
    },
    {
      id: "arrangements",
      title: "5. Arrangements",
      fields: [
        { id: "resources", label: "What we need from you", type: "textarea", help: "Rooms, people, records, access, safety equipment." },
        { id: "safety", label: "Site safety and security rules for the team", type: "textarea" },
        { id: "planner", label: "Plan prepared by (team leader)", type: "text", required: true },
      ],
    },
  ],
};

export const APPLICATION_FORM: FormSchema = {
  version: "2026.1",
  title: "Application for Certification",
  sections: [
    {
      id: "applicant",
      title: "1. Applicant",
      fields: [
        { id: "legalName", label: "Registered legal name", type: "text", required: true },
        { id: "tradingName", label: "Trading name (if different)", type: "text" },
        { id: "registrationNo", label: "Company registration number", type: "text", required: true },
        {
          id: "legalStatus",
          label: "Legal status",
          type: "select",
          required: true,
          options: ["Limited company", "Partnership", "Sole trader", "Public body", "Other"],
        },
        { id: "address", label: "Registered address", type: "textarea", required: true },
        { id: "country", label: "Country", type: "text", required: true },
        { id: "website", label: "Website", type: "text" },
        { id: "contactName", label: "Management representative", type: "text", required: true },
        { id: "contactPosition", label: "Position", type: "text", required: true },
        { id: "contactEmail", label: "Email", type: "text", required: true },
        { id: "contactPhone", label: "Telephone", type: "text", required: true },
      ],
    },
    {
      id: "scope",
      title: "2. Scope of certification",
      intro: "The scope wording here is what will appear on the certificate.",
      fields: [
        {
          id: "standards",
          label: "Standards applied for",
          type: "multiselect",
          required: true,
          options: ["ISO9001", "ISO14001", "ISO45001", "ISO22000", "ISO27001", "ISO20000"],
        },
        {
          id: "integrated",
          label: "Request a combined (integrated) audit?",
          type: "select",
          options: YES_NO,
          help: "Only available where the systems share documentation, internal audit and management review.",
          visibleWhen: { field: "standards", in: ["ISO9001", "ISO14001", "ISO45001", "ISO22000", "ISO27001", "ISO20000"] },
        },
        { id: "scopeStatement", label: "Proposed scope statement", type: "textarea", required: true },
        { id: "naceCode", label: "NACE / EA code", type: "text", required: true },
        { id: "products", label: "Main products and services", type: "textarea", required: true },
        { id: "processes", label: "Key processes carried out", type: "textarea", required: true },
        {
          id: "hasExclusions",
          label: "Any clauses excluded / not applicable?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "exclusions",
          label: "Exclusions and justification",
          type: "textarea",
          required: true,
          visibleWhen: { field: "hasExclusions", in: ["Yes"] },
        },
        {
          id: "designInScope",
          label: "Is design and development within scope?",
          type: "select",
          options: YES_NO,
          required: true,
        },
      ],
    },
    {
      id: "size",
      title: "3. Size, sites and shifts",
      intro: "These figures drive the audit duration calculation, so they are checked at review.",
      fields: [
        { id: "totalEmployees", label: "Total employees", type: "number", required: true, unit: "people" },
        {
          id: "effectiveEmployees",
          label: "Effective employees within scope",
          type: "number",
          required: true,
          unit: "people",
          help: "Full-time equivalents carrying out activities in scope, including part-time and seasonal staff pro rata.",
        },
        { id: "siteCount", label: "Number of sites in scope", type: "number", required: true },
        { id: "shiftCount", label: "Number of shifts", type: "number", required: true },
        {
          id: "shiftsIdentical",
          label: "Do all shifts carry out identical activities under identical controls?",
          type: "select",
          options: YES_NO,
          required: true,
          visibleWhen: { field: "shiftCount", in: [2, 3, 4, 5, "2", "3", "4", "5"] },
        },
        {
          id: "temporarySites",
          label: "Temporary sites / project sites in scope",
          type: "textarea",
          help: "Construction sites, installation projects and similar.",
        },
        {
          id: "homeworkers",
          label: "Number of remote or home-based workers",
          type: "number",
        },
      ],
    },
    {
      id: "system",
      title: "4. Management system status",
      fields: [
        { id: "systemSince", label: "System operating since", type: "date", required: true },
        {
          id: "documented",
          label: "Is the system fully documented?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "internalAuditDone",
          label: "Has a full internal audit cycle been completed?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "managementReviewDone",
          label: "Has a management review been held?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "previouslyCertified",
          label: "Currently or previously certified?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "previousCB",
          label: "Previous certification body",
          type: "text",
          required: true,
          visibleWhen: { field: "previouslyCertified", in: ["Yes"] },
        },
        {
          id: "transferReason",
          label: "Reason for transfer",
          type: "textarea",
          required: true,
          visibleWhen: { field: "previouslyCertified", in: ["Yes"] },
        },
        {
          id: "existingExpiry",
          label: "Existing certificate expiry date",
          type: "date",
          visibleWhen: { field: "previouslyCertified", in: ["Yes"] },
        },
        {
          id: "outstandingNCs",
          label: "Any outstanding non-conformities with the current body?",
          type: "textarea",
          visibleWhen: { field: "previouslyCertified", in: ["Yes"] },
        },
        {
          id: "consultancyUsed",
          label: "Has a consultant assisted with the system?",
          type: "select",
          options: YES_NO,
          required: true,
          help: "Declared so that impartiality risk can be assessed. It does not prevent certification.",
        },
        {
          id: "consultantName",
          label: "Consultant / consultancy name",
          type: "text",
          required: true,
          visibleWhen: { field: "consultancyUsed", in: ["Yes"] },
        },
      ],
    },
    {
      id: "scheme",
      title: "5. Scheme-specific information",
      intro: "Only the questions relevant to the standards you selected are shown.",
      fields: [
        {
          id: "haccpStudies",
          label: "Number of distinct HACCP studies",
          type: "number",
          required: true,
          help: "Each product family with a different hazard profile counts as one study.",
          visibleWhen: { field: "standards", in: ["ISO22000"] },
        },
        {
          id: "foodCategories",
          label: "Food chain categories (per ISO/TS 22003)",
          type: "text",
          required: true,
          visibleWhen: { field: "standards", in: ["ISO22000"] },
        },
        {
          id: "ismsScope",
          label: "ISMS scope boundaries",
          type: "textarea",
          required: true,
          visibleWhen: { field: "standards", in: ["ISO27001"] },
        },
        {
          id: "soaVersion",
          label: "Statement of Applicability version and date",
          type: "text",
          required: true,
          visibleWhen: { field: "standards", in: ["ISO27001"] },
        },
        {
          id: "soaExclusions",
          label: "Annex A controls excluded and justification",
          type: "textarea",
          visibleWhen: { field: "standards", in: ["ISO27001"] },
        },
        {
          id: "developmentActivity",
          label: "Is software development in scope?",
          type: "select",
          options: YES_NO,
          visibleWhen: { field: "standards", in: ["ISO27001", "ISO20000"] },
        },
        {
          id: "significantAspects",
          label: "Significant environmental aspects",
          type: "textarea",
          required: true,
          visibleWhen: { field: "standards", in: ["ISO14001"] },
        },
        {
          id: "environmentalPermits",
          label: "Environmental permits and licences held",
          type: "textarea",
          visibleWhen: { field: "standards", in: ["ISO14001"] },
        },
        {
          id: "highRiskActivities",
          label: "High-risk activities carried out",
          type: "textarea",
          required: true,
          help: "Work at height, confined spaces, hazardous substances, heavy plant, and similar.",
          visibleWhen: { field: "standards", in: ["ISO45001"] },
        },
        {
          id: "accidentHistory",
          label: "Reportable accidents in the last three years",
          type: "textarea",
          required: true,
          visibleWhen: { field: "standards", in: ["ISO45001"] },
        },
      ],
    },
    {
      id: "legal",
      title: "6. Legal and regulatory",
      fields: [
        { id: "legislation", label: "Applicable legislation and regulations", type: "textarea", required: true },
        {
          id: "enforcementAction",
          label: "Any enforcement action, prosecution or notice in the last three years?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "enforcementDetail",
          label: "Details of enforcement action",
          type: "textarea",
          required: true,
          visibleWhen: { field: "enforcementAction", in: ["Yes"] },
        },
      ],
    },
    {
      id: "outsourced",
      title: "7. Outsourced processes",
      fields: [
        {
          id: "hasOutsourced",
          label: "Are any processes in scope outsourced?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "outsourcedList",
          label: "Outsourced processes and providers",
          type: "textarea",
          required: true,
          visibleWhen: { field: "hasOutsourced", in: ["Yes"] },
        },
        {
          id: "outsourcedControl",
          label: "How is control over these processes maintained?",
          type: "textarea",
          required: true,
          visibleWhen: { field: "hasOutsourced", in: ["Yes"] },
        },
      ],
    },
    {
      id: "logistics",
      title: "8. Audit logistics",
      fields: [
        { id: "workingLanguage", label: "Working language on site", type: "text", required: true },
        {
          id: "interpreterNeeded",
          label: "Will an interpreter be required?",
          type: "select",
          options: YES_NO,
          required: true,
        },
        {
          id: "remotePossible",
          label: "Can part of the audit be conducted remotely?",
          type: "select",
          options: YES_NO,
          required: true,
          help: "Document review and interviews can often be done by ICT, reducing cost.",
        },
        {
          id: "accessRestrictions",
          label: "Site access, security or health restrictions",
          type: "textarea",
        },
        { id: "preferredStart", label: "Preferred audit start date", type: "date" },
      ],
    },
    {
      id: "declaration",
      title: "9. Declaration",
      fields: [
        {
          id: "acceptsRules",
          label: "The applicant accepts the certification rules and the obligation to comply with them",
          type: "boolean",
          required: true,
        },
        {
          id: "acceptsWitness",
          label: "The applicant accepts that the accreditation body may witness an audit",
          type: "boolean",
          required: true,
        },
        { id: "signatoryName", label: "Signed by", type: "text", required: true },
        { id: "signatoryPosition", label: "Position", type: "text", required: true },
        { id: "signatureDate", label: "Date", type: "date", required: true },
      ],
    },
  ],
};
