export type SchemeId =
  | "ISO9001"
  | "ISO14001"
  | "ISO45001"
  | "ISO22000"
  | "ISO27001"
  | "ISO20000";

export type AuditStage = "STAGE1" | "STAGE2" | "SURVEILLANCE" | "RECERTIFICATION";

export type Complexity = "HIGH" | "MEDIUM" | "LOW" | "LIMITED";

export type Site = {
  id: string;
  name: string;
  employees: number;
  isHeadOffice?: boolean;
  /** Temporary sites are excluded from the multi-site sample per IAF MD 1 §9.1. */
  temporary?: boolean;
};

/** A named ± adjustment the auditor ticks on. Percentages, signed. */
export type Adjustment = {
  code: string;
  label: string;
  rule: string;
  percent: number;
};

export type SchemeInput = {
  scheme: SchemeId;
  complexity?: Complexity;
  /** ISO 22000 only: number of distinct HACCP studies in scope. */
  haccpStudies?: number;
};

export type Override = {
  /** Which computed value is being replaced. */
  target: "TOTAL" | AuditStage;
  value: number;
  by: string;
  justification: string;
};

export type AuditInput = {
  schemes: SchemeInput[];
  sites: Site[];
  shifts: { count: number; identical: boolean };
  /** Codes from ADJUSTMENTS, chosen by the scheme manager. */
  adjustments: string[];
  integrated: boolean;
  /** IMS reduction actually applied, as a positive percent. IAF MD 11 §6.3. */
  integrationPercent?: number;
  /**
   * Effective personnel, when it differs from the site headcount: part-time and
   * seasonal staff pro rata, non-scope staff excluded (IAF MD 5 §5). Replaces
   * the headcount in the table lookup, and must say why.
   */
  effectiveEmployees?: { value: number; justification: string };
  overrides?: Override[];
};

export type StepOp = "base" | "add" | "percent" | "cap" | "override" | "note";

export type Step = {
  rule: string;
  label: string;
  op: StepOp;
  /** Signed percent for `percent`, absolute days for `add`. */
  amount?: number;
  from: number;
  to: number;
  justification?: string;
};

export type Derivation = {
  scheme?: SchemeId;
  steps: Step[];
  /** Stage 1 + Stage 2 combined, i.e. the initial certification audit. */
  initial: number;
  stages: Record<AuditStage, number>;
  warnings: string[];
};
