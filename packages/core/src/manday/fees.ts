import type { AuditStage, Derivation } from "./types.ts";

export type FeeInput = {
  currency: string;
  dayRate: number;
  travelDaysPerVisit: number;
  travelDayRate: number;
  expensesPerVisit: number;
  /** Annual maintenance / accreditation levy. */
  annualFee: number;
  applicationFee: number;
  certificateFee: number;
  /** Indexation applied to each subsequent year. */
  annualIncreasePercent?: number;
};

export type FeeLine = { label: string; qty: number; unit: number; amount: number };

export type FeeYear = {
  year: number;
  stage: AuditStage;
  label: string;
  mandays: number;
  lines: FeeLine[];
  total: number;
};

export type FeeSchedule = { currency: string; years: FeeYear[]; total: number };

/**
 * Half away from zero to cents, so a credit note mirrors its invoice exactly.
 * toPrecision strips float noise first: 1.005 * 100 is 100.49999999999999.
 * Exported so invoices round exactly as the proposal did.
 */
export const money = (n: number) => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(12))) / 100 || 0;

const SCHEDULE: { year: number; stage: AuditStage; label: string }[] = [
  { year: 1, stage: "STAGE1", label: "Stage 1 audit" },
  { year: 1, stage: "STAGE2", label: "Stage 2 audit" },
  { year: 2, stage: "SURVEILLANCE", label: "Surveillance audit 1" },
  { year: 3, stage: "SURVEILLANCE", label: "Surveillance audit 2" },
  { year: 3, stage: "RECERTIFICATION", label: "Recertification audit" },
];

export function computeFees(d: Derivation, f: FeeInput): FeeSchedule {
  const index = (year: number) =>
    Math.pow(1 + (f.annualIncreasePercent ?? 0) / 100, year - 1);

  // Annual = once per calendar year, even when a year holds two visits
  // (year 3 has both surveillance 2 and the recertification audit).
  const annualCharged = new Set<number>();

  const years = SCHEDULE.map((row) => {
    const mandays = d.stages[row.stage];
    const rate = f.dayRate * index(row.year);
    const lines: FeeLine[] = [
      { label: `Audit time — ${row.label}`, qty: mandays, unit: money(rate), amount: money(mandays * rate) },
    ];

    if (f.travelDaysPerVisit > 0) {
      lines.push({
        label: "Travel time",
        qty: f.travelDaysPerVisit,
        unit: money(f.travelDayRate * index(row.year)),
        amount: money(f.travelDaysPerVisit * f.travelDayRate * index(row.year)),
      });
    }
    if (f.expensesPerVisit > 0) {
      lines.push({ label: "Travel & subsistence", qty: 1, unit: f.expensesPerVisit, amount: f.expensesPerVisit });
    }
    if (row.stage === "STAGE1" && f.applicationFee > 0) {
      lines.push({ label: "Application & review fee", qty: 1, unit: f.applicationFee, amount: f.applicationFee });
    }
    if (row.stage === "STAGE2" && f.certificateFee > 0) {
      lines.push({ label: "Certificate issue", qty: 1, unit: f.certificateFee, amount: f.certificateFee });
    }
    if (row.stage !== "STAGE1" && f.annualFee > 0 && !annualCharged.has(row.year)) {
      annualCharged.add(row.year);
      lines.push({ label: "Annual maintenance fee", qty: 1, unit: f.annualFee, amount: f.annualFee });
    }

    return {
      ...row,
      mandays,
      lines,
      total: money(lines.reduce((sum, l) => sum + l.amount, 0)),
    };
  });

  return {
    currency: f.currency,
    years,
    total: money(years.reduce((sum, y) => sum + y.total, 0)),
  };
}
