import { APPLICATION_FORM, AUDIT_PLAN_FORM, AUDIT_REPORT_FORM } from "./forms.ts";
import { DEFAULT_STAGES } from "./pipeline.ts";

/**
 * Everything a fresh certification body needs before its first lead: the sales
 * board's columns and the forms the cycle cannot run without. Shared by
 * signup and the seed so a demo body and a real one start from the same place.
 */
export const BOOTSTRAP_STAGES = DEFAULT_STAGES.map((s) => ({ ...s }));

export const BOOTSTRAP_TEMPLATES = [
  {
    key: "application",
    name: "Application for Certification",
    category: "SALES",
    intro:
      "Completed by the client. Drives the audit duration calculation, so the size figures are verified at review.",
    schema: APPLICATION_FORM,
  },
  {
    key: "audit-plan",
    name: "Audit Plan",
    category: "AUDIT",
    intro:
      "Prepared by the team leader before each audit after Stage 1, sent to the client and agreed in advance (ISO 17021-1 §9.2.3).",
    schema: AUDIT_PLAN_FORM,
  },
  {
    key: "audit-report",
    name: "Audit Report",
    category: "AUDIT",
    intro:
      "Written by the team leader after each audit and read by the certification decision maker.",
    schema: AUDIT_REPORT_FORM,
  },
].map((t) => ({ ...t, version: t.schema.version, schema: JSON.stringify(t.schema) }));
