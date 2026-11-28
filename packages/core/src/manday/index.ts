import { TABLES, baseDays, byCode, type SchemeTable } from "./tables.ts";
import type {
  AuditInput,
  AuditStage,
  Derivation,
  SchemeId,
  SchemeInput,
  Site,
  Step,
} from "./types.ts";

export * from "./types.ts";
export { TABLES, ADJUSTMENTS, baseDays } from "./tables.ts";
export * from "./resolve.ts";

/** Certification bodies quote in half days. */
export const round05 = (n: number) => Math.round(n * 2) / 2;

/** IAF MD 5 §9.1.4 — total reduction may never exceed 30% of the table value. */
const MAX_REDUCTION = 30;

/**
 * Share of a sampled satellite site's own table duration that is added to the
 * audit. ponytail: flat factor, replace with per-site full MD 5 computation if
 * the accreditation body challenges the sampling model.
 */
const SITE_FACTOR = 0.5;

const STAGE1_SHARE = 0.3;
const SURVEILLANCE_SHARE = 1 / 3;
const RECERT_SHARE = 2 / 3;

const MIN_AUDIT_DAYS = 1;

/** IAF MD 1:2018 §9.1.2 — sample y = √x sites, rounded up. */
export function sampleSize(siteCount: number, stage: AuditStage = "STAGE2"): number {
  if (siteCount <= 0) return 0;
  const multiplier =
    stage === "SURVEILLANCE" ? 0.6 : stage === "RECERTIFICATION" ? 0.8 : 1;
  return Math.ceil(multiplier * Math.sqrt(siteCount));
}

function push(steps: Step[], step: Omit<Step, "from" | "to">, from: number, to: number) {
  steps.push({ ...step, from: round(from), to: round(to) });
  return to;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Duration for one standard, before any IMS integration. */
export function computeScheme(
  input: AuditInput,
  s: SchemeInput,
  tables: Record<SchemeId, SchemeTable> = TABLES,
): Derivation {
  const table = tables[s.scheme];
  const steps: Step[] = [];
  const warnings: string[] = [];

  if (!table.verified) {
    warnings.push(
      `${table.rule} has not been verified against a controlled copy of the standard. Verify before issuing this proposal.`,
    );
  }

  const permanent = input.sites.filter((x) => !x.temporary);
  const headcount = permanent.reduce((sum, x) => sum + x.employees, 0);
  const employees = effectiveHeadcount(input, headcount, warnings);

  let v = baseDays(table, employees);
  push(
    steps,
    {
      rule: table.rule,
      label:
        employees === headcount
          ? `${employees} effective employees across ${permanent.length} site(s)`
          : `${employees} effective personnel (${headcount} headcount) across ${permanent.length} site(s)`,
      op: "base",
      justification: employees === headcount ? undefined : input.effectiveEmployees?.justification,
    },
    0,
    v,
  );

  if (s.scheme === "ISO22000" && (s.haccpStudies ?? 1) > 1) {
    const extra = ((s.haccpStudies ?? 1) - 1) * 0.5;
    v = push(
      steps,
      {
        rule: "IAF MD 5:2019 §A.4",
        label: `${s.haccpStudies} HACCP studies (+0.5 day each beyond the first)`,
        op: "add",
        amount: extra,
      },
      v,
      v + extra,
    );
  }

  const satellites = permanent.filter((x) => !x.isHeadOffice);
  if (satellites.length > 0) {
    const y = sampleSize(satellites.length);
    const sampled = pickSample(satellites, y);
    const extra = sampled.reduce(
      (sum, site) => sum + Math.max(0.5, baseDays(table, site.employees) * SITE_FACTOR),
      0,
    );
    v = push(
      steps,
      {
        rule: "IAF MD 1:2018 §9.1.2",
        label: `Multi-site: ${satellites.length} satellite site(s), sample √${satellites.length} = ${y}`,
        op: "add",
        amount: extra,
        justification: sampled.map((x) => x.name).join(", "),
      },
      v,
      v + extra,
    );
  }

  if (input.shifts.count > 1 && !input.shifts.identical) {
    const pct = Math.min(30, (input.shifts.count - 1) * 10);
    v = push(
      steps,
      {
        rule: "IAF MD 5:2019 §9.1.2",
        label: `${input.shifts.count} non-identical shifts`,
        op: "percent",
        amount: pct,
      },
      v,
      v * (1 + pct / 100),
    );
  }

  const chosen = input.adjustments.map(byCode).filter((a) => a !== undefined);
  const increases = chosen.filter((a) => a.percent > 0);
  const reductions = chosen.filter((a) => a.percent < 0);

  const upPct = increases.reduce((sum, a) => sum + a.percent, 0);
  if (upPct > 0) {
    v = push(
      steps,
      {
        rule: "IAF MD 5:2019 §9.1.2",
        label: `Increases: ${increases.map((a) => a.label).join("; ")}`,
        op: "percent",
        amount: upPct,
      },
      v,
      v * (1 + upPct / 100),
    );
  }

  const rawDownPct = reductions.reduce((sum, a) => sum + a.percent, 0);
  const downPct = Math.max(-MAX_REDUCTION, rawDownPct);
  if (rawDownPct < 0) {
    v = push(
      steps,
      {
        rule: "IAF MD 5:2019 §9.1.3",
        label: `Reductions: ${reductions.map((a) => a.label).join("; ")}`,
        op: "percent",
        amount: downPct,
      },
      v,
      v * (1 + downPct / 100),
    );
  }
  if (rawDownPct < downPct) {
    warnings.push(
      `Requested reduction of ${Math.abs(rawDownPct)}% exceeds the 30% ceiling and was capped.`,
    );
    push(
      steps,
      {
        rule: "IAF MD 5:2019 §9.1.4",
        label: `Reduction capped at ${MAX_REDUCTION}% (requested ${Math.abs(rawDownPct)}%)`,
        op: "cap",
      },
      v,
      v,
    );
  }

  const rounded = Math.max(MIN_AUDIT_DAYS, round05(v));
  if (rounded !== round(v)) {
    v = push(
      steps,
      { rule: "Quoting policy", label: "Rounded to nearest half day", op: "note" },
      v,
      rounded,
    );
  }

  return { scheme: s.scheme, steps, initial: rounded, stages: split(rounded), warnings };
}

/**
 * IAF MD 5 §5: the duration table is entered with effective personnel, not
 * payroll headcount. A declared figure replaces the site total only when it is
 * justified; an unjustified one is ignored and said so, exactly like an
 * override.
 */
function effectiveHeadcount(input: AuditInput, headcount: number, warnings: string[]): number {
  const e = input.effectiveEmployees;
  if (!e) return headcount;
  if (!(e.value > 0)) return headcount;
  if (!e.justification?.trim()) {
    warnings.push(
      `Effective personnel of ${e.value} ignored: no justification recorded. The site headcount of ${headcount} was used.`,
    );
    return headcount;
  }
  return Math.round(e.value);
}

/**
 * Deterministic sample: sites visited least often in this cycle first, then the
 * largest. IAF MD 1 §9.1.2 wants every site seen across the certification
 * cycle, so `seen` (site ids already sampled on earlier visits) rotates the
 * selection instead of hitting the same big satellites every time.
 */
function pickSample(sites: Site[], n: number, seen: string[] = []): Site[] {
  const times = (id: string) => seen.filter((x) => x === id).length;
  return [...sites]
    .sort(
      (a, b) =>
        times(a.id) - times(b.id) || b.employees - a.employees || a.id.localeCompare(b.id),
    )
    .slice(0, n);
}

/**
 * Which sites a given visit covers. The head office is audited every time; the
 * satellites are sampled √x, reduced for surveillance and recertification.
 * Temporary sites are outside the sample (IAF MD 1 §9.1).
 *
 * Single-site clients fall out of this naturally: no satellites, so the sample
 * is just the one site.
 */
export function siteSample(sites: Site[], stage: AuditStage = "STAGE2", seen: string[] = []): Site[] {
  const permanent = sites.filter((x) => !x.temporary);
  const satellites = permanent.filter((x) => !x.isHeadOffice);
  return [
    ...permanent.filter((x) => x.isHeadOffice),
    ...pickSample(satellites, sampleSize(satellites.length, stage), seen),
  ];
}

function split(initial: number): Record<AuditStage, number> {
  const stage1 = round05(initial * STAGE1_SHARE);
  return {
    STAGE1: stage1,
    STAGE2: round05(initial - stage1),
    SURVEILLANCE: Math.max(MIN_AUDIT_DAYS, round05(initial * SURVEILLANCE_SHARE)),
    RECERTIFICATION: Math.max(MIN_AUDIT_DAYS, round05(initial * RECERT_SHARE)),
  };
}

/**
 * The whole audit programme. Computes each standard independently, then applies
 * the integrated-management-system reduction to the combined figure.
 */
export function computeAudit(
  input: AuditInput,
  tables: Record<SchemeId, SchemeTable> = TABLES,
): Derivation & { perScheme: Derivation[] } {
  if (input.schemes.length === 0) {
    return {
      steps: [],
      initial: 0,
      stages: { STAGE1: 0, STAGE2: 0, SURVEILLANCE: 0, RECERTIFICATION: 0 },
      warnings: ["No standard is in scope yet. Select at least one to compute a duration."],
      perScheme: [],
    };
  }
  const perScheme = input.schemes.map((s) => computeScheme(input, s, tables));
  const steps: Step[] = [];
  // Input-level warnings (an unjustified headcount, say) recur per scheme; say them once.
  const warnings = [...new Set(perScheme.flatMap((d) => d.warnings))];

  const summed = perScheme.reduce((sum, d) => sum + d.initial, 0);
  let v = summed;

  if (perScheme.length > 1) {
    push(
      steps,
      {
        rule: "Combined",
        label: perScheme.map((d) => `${d.scheme} ${d.initial}d`).join(" + "),
        op: "base",
      },
      0,
      summed,
    );
  } else {
    push(
      steps,
      { rule: tables[perScheme[0].scheme!].rule, label: `${perScheme[0].scheme} single standard`, op: "base" },
      0,
      summed,
    );
  }

  if (input.integrated && perScheme.length > 1) {
    const pct = -Math.abs(input.integrationPercent ?? 20);
    v = push(
      steps,
      {
        rule: "IAF MD 11:2019 §6.3",
        label: `Integrated management system across ${perScheme.length} standards`,
        op: "percent",
        amount: pct,
      },
      v,
      v * (1 + pct / 100),
    );

    const largest = Math.max(...perScheme.map((d) => d.initial));
    if (v < largest) {
      warnings.push(
        `Integrated duration (${round05(v)}d) fell below the largest single standard (${largest}d) and was raised to it.`,
      );
      v = push(
        steps,
        {
          rule: "IAF MD 11:2019 §6.3",
          label: "Floor: combined audit may not be shorter than the largest single standard",
          op: "cap",
        },
        v,
        largest,
      );
    }
  }

  v = Math.max(MIN_AUDIT_DAYS, round05(v));
  let stages = split(v);

  for (const o of input.overrides ?? []) {
    if (!o.justification?.trim()) {
      warnings.push(`Override of ${o.target} ignored: no justification recorded.`);
      continue;
    }
    // Typed into a form: nothing below half a day is an audit.
    if (!(Number.isFinite(o.value) && o.value >= 0.5)) {
      warnings.push(`Override of ${o.target} ignored: ${o.value} is not a duration (at least 0.5 days).`);
      continue;
    }
    const before = o.target === "TOTAL" ? v : stages[o.target];
    push(
      steps,
      {
        rule: "Manual override",
        label: `${o.target} overridden by ${o.by}`,
        op: "override",
        justification: o.justification,
      },
      before,
      o.value,
    );
    warnings.push(`${o.target} manually overridden by ${o.by}: ${o.justification}`);
    // IAF MD 5 caps reductions at 30%; an override past that needs the scheme manager's eyes, not silence.
    if (o.target === "TOTAL" && o.value < round05(v * 0.7))
      warnings.push(`TOTAL override (${o.value}d) is more than 30% below the calculated ${v}d — below the IAF MD 5 reduction floor.`);
    if (o.target === "TOTAL") {
      v = o.value;
      stages = split(v);
    } else {
      stages = { ...stages, [o.target]: o.value };
    }
  }

  return { steps, initial: v, stages, warnings, perScheme };
}
