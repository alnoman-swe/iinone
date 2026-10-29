import type { Adjustment, SchemeId } from "./types.ts";

/**
 * Audit-duration tables transcribed from the published IAF mandatory documents.
 *
 * `verified: false` means nobody at this certification body has yet signed the
 * table off against their controlled copy of the standard. Unverified tables
 * still compute, but every derivation that touches one carries a warning, so an
 * unchecked number can never reach a client proposal unnoticed.
 */
export type Band = { upTo: number; days: number };

export type SchemeTable = {
  id: SchemeId;
  name: string;
  rule: string;
  verified: boolean;
  /** Ascending bands on effective employee count. Last band is the ceiling. */
  bands: Band[];
  /** Days added per band beyond the table ceiling, per IAF MD 5 §A.2 progression. */
  beyondCeiling: { per: number; days: number };
  notes?: string;
};

const QMS: Band[] = [
  { upTo: 5, days: 1.5 },
  { upTo: 10, days: 2 },
  { upTo: 15, days: 2.5 },
  { upTo: 25, days: 3 },
  { upTo: 45, days: 4 },
  { upTo: 65, days: 5 },
  { upTo: 85, days: 6 },
  { upTo: 125, days: 7 },
  { upTo: 175, days: 8 },
  { upTo: 275, days: 9 },
  { upTo: 425, days: 10 },
  { upTo: 625, days: 11 },
  { upTo: 875, days: 12 },
  { upTo: 1175, days: 13 },
  { upTo: 1550, days: 14 },
  { upTo: 2025, days: 15 },
  { upTo: 2675, days: 16 },
  { upTo: 3450, days: 17 },
  { upTo: 4350, days: 18 },
  { upTo: 5450, days: 19 },
  { upTo: 6800, days: 20 },
  { upTo: 8500, days: 21 },
  { upTo: 10700, days: 22 },
];

const EMS: Band[] = [
  { upTo: 5, days: 2 },
  { upTo: 10, days: 2.5 },
  { upTo: 15, days: 3 },
  { upTo: 25, days: 3.5 },
  { upTo: 45, days: 4 },
  { upTo: 65, days: 5 },
  { upTo: 85, days: 6 },
  { upTo: 125, days: 7 },
  { upTo: 175, days: 8 },
  { upTo: 275, days: 9 },
  { upTo: 425, days: 10 },
  { upTo: 625, days: 11 },
  { upTo: 875, days: 12 },
  { upTo: 1175, days: 13 },
  { upTo: 1550, days: 15 },
  { upTo: 2025, days: 16 },
  { upTo: 2675, days: 18 },
  { upTo: 3450, days: 19 },
  { upTo: 4350, days: 20 },
  { upTo: 5450, days: 21 },
  { upTo: 6800, days: 23 },
  { upTo: 8500, days: 25 },
  { upTo: 10700, days: 27 },
];

const OHSMS: Band[] = [
  { upTo: 5, days: 1.5 },
  { upTo: 10, days: 2 },
  { upTo: 15, days: 2.5 },
  { upTo: 25, days: 3 },
  { upTo: 45, days: 4 },
  { upTo: 65, days: 5 },
  { upTo: 85, days: 6 },
  { upTo: 125, days: 7 },
  { upTo: 175, days: 8.5 },
  { upTo: 275, days: 10 },
  { upTo: 425, days: 11 },
  { upTo: 625, days: 12 },
  { upTo: 875, days: 13 },
  { upTo: 1175, days: 15 },
  { upTo: 1550, days: 16 },
  { upTo: 2025, days: 17 },
  { upTo: 2675, days: 18 },
  { upTo: 3450, days: 19 },
  { upTo: 4350, days: 20 },
  { upTo: 5450, days: 21 },
  { upTo: 6800, days: 23 },
  { upTo: 8500, days: 25 },
  { upTo: 10700, days: 27 },
];

const FSMS: Band[] = [
  { upTo: 19, days: 1.5 },
  { upTo: 49, days: 2 },
  { upTo: 79, days: 2.5 },
  { upTo: 125, days: 3 },
  { upTo: 175, days: 3.5 },
  { upTo: 275, days: 4 },
  { upTo: 425, days: 4.5 },
  { upTo: 625, days: 5 },
  { upTo: 875, days: 5.5 },
  { upTo: 1175, days: 6 },
  { upTo: 1550, days: 6.5 },
  { upTo: 2025, days: 7 },
  { upTo: 2675, days: 7.5 },
  { upTo: 3450, days: 8 },
  { upTo: 4350, days: 8.5 },
  { upTo: 5450, days: 9 },
  { upTo: 6800, days: 9.5 },
  { upTo: 8500, days: 10 },
  { upTo: 10700, days: 10.5 },
];

const ISMS: Band[] = [
  { upTo: 10, days: 5 },
  { upTo: 15, days: 6 },
  { upTo: 25, days: 7 },
  { upTo: 45, days: 8.5 },
  { upTo: 65, days: 10 },
  { upTo: 85, days: 11 },
  { upTo: 125, days: 12 },
  { upTo: 175, days: 13 },
  { upTo: 275, days: 14 },
  { upTo: 425, days: 15 },
  { upTo: 625, days: 16.5 },
  { upTo: 875, days: 17.5 },
  { upTo: 1175, days: 18.5 },
  { upTo: 1550, days: 19.5 },
  { upTo: 2025, days: 21 },
  { upTo: 2675, days: 22 },
  { upTo: 3450, days: 23 },
  { upTo: 4350, days: 24 },
  { upTo: 5450, days: 25 },
  { upTo: 6800, days: 26 },
  { upTo: 8500, days: 27 },
  { upTo: 10700, days: 28 },
];

const ITSMS: Band[] = [
  { upTo: 5, days: 3.5 },
  { upTo: 10, days: 4 },
  { upTo: 15, days: 4.5 },
  { upTo: 25, days: 5 },
  { upTo: 45, days: 6 },
  { upTo: 65, days: 7 },
  { upTo: 85, days: 8 },
  { upTo: 125, days: 9 },
  { upTo: 175, days: 10 },
  { upTo: 275, days: 11 },
  { upTo: 425, days: 12 },
  { upTo: 625, days: 13 },
  { upTo: 875, days: 14 },
  { upTo: 1175, days: 15 },
  { upTo: 1550, days: 16 },
  { upTo: 2025, days: 17 },
  { upTo: 2675, days: 18 },
  { upTo: 3450, days: 19 },
  { upTo: 4350, days: 20 },
  { upTo: 5450, days: 21 },
  { upTo: 6800, days: 22 },
  { upTo: 8500, days: 23 },
  { upTo: 10700, days: 24 },
];

export const TABLES: Record<SchemeId, SchemeTable> = {
  ISO9001: {
    id: "ISO9001",
    name: "ISO 9001 Quality Management",
    rule: "IAF MD 5:2019 Table QMS",
    verified: false,
    bands: QMS,
    beyondCeiling: { per: 2200, days: 1 },
  },
  ISO14001: {
    id: "ISO14001",
    name: "ISO 14001 Environmental Management",
    rule: "IAF MD 5:2019 Table EMS",
    verified: false,
    bands: EMS,
    beyondCeiling: { per: 2200, days: 1 },
  },
  ISO45001: {
    id: "ISO45001",
    name: "ISO 45001 Occupational Health & Safety",
    rule: "IAF MD 22:2019 Table 1",
    verified: false,
    bands: OHSMS,
    beyondCeiling: { per: 2200, days: 1 },
  },
  ISO22000: {
    id: "ISO22000",
    name: "ISO 22000 Food Safety",
    rule: "IAF MD 5:2019 Table FSMS",
    verified: false,
    bands: FSMS,
    beyondCeiling: { per: 2200, days: 0.5 },
    notes: "Add 0.5 day for each HACCP study beyond the first.",
  },
  ISO27001: {
    id: "ISO27001",
    name: "ISO/IEC 27001 Information Security",
    rule: "IAF MD 5:2019 Table ISMS",
    verified: false,
    bands: ISMS,
    beyondCeiling: { per: 2200, days: 1 },
  },
  ISO20000: {
    id: "ISO20000",
    name: "ISO/IEC 20000-1 IT Service Management",
    rule: "IAF MD 5:2019 Table ITSMS",
    verified: false,
    bands: ITSMS,
    beyondCeiling: { per: 2200, days: 1 },
  },
};

/**
 * The catalogue of ± factors from IAF MD 5:2019 §9. The scheme manager ticks
 * these; the engine sums them. Editing a percentage here changes every future
 * quote and nothing else.
 */
export const ADJUSTMENTS: Adjustment[] = [
  { code: "MATURE_SYSTEM", label: "Mature system, certified >3 years", rule: "IAF MD 5 §9.1.3", percent: -10 },
  { code: "PRIOR_KNOWLEDGE", label: "CB already audits client to another standard", rule: "IAF MD 5 §9.1.3", percent: -10 },
  { code: "REPETITIVE", label: "Highly repetitive / low-complexity processes", rule: "IAF MD 5 §9.1.3", percent: -10 },
  { code: "AUTOMATION", label: "High degree of automation", rule: "IAF MD 5 §9.1.3", percent: -5 },
  { code: "SMALL_SITE", label: "Small physical site relative to headcount", rule: "IAF MD 5 §9.1.3", percent: -5 },
  { code: "SIMPLE_TEMP_STAFF", label: "Large share of staff doing simple identical tasks", rule: "IAF MD 5 §9.1.3", percent: -10 },
  { code: "REMOTE_ICT", label: "Portion audited remotely via ICT", rule: "IAF MD 4:2018", percent: -10 },

  { code: "COMPLEX_LOGISTICS", label: "Complicated logistics / multiple buildings", rule: "IAF MD 5 §9.1.2", percent: 10 },
  { code: "LANGUAGES", label: "Interpreters required", rule: "IAF MD 5 §9.1.2", percent: 20 },
  { code: "LARGE_SITE", label: "Very large site for the headcount", rule: "IAF MD 5 §9.1.2", percent: 10 },
  { code: "REGULATED", label: "Highly regulated / high legal load", rule: "IAF MD 5 §9.1.2", percent: 15 },
  { code: "COMPLEX_PROCESSES", label: "High number of unique or complex processes", rule: "IAF MD 5 §9.1.2", percent: 15 },
  { code: "DESIGN_ACTIVITY", label: "Design & development within scope", rule: "IAF MD 5 §9.1.2", percent: 10 },
];

export const byCode = (code: string) => ADJUSTMENTS.find((a) => a.code === code);

/** Table lookup with the beyond-ceiling progression applied. */
export function baseDays(table: SchemeTable, employees: number): number {
  const n = Math.max(1, Math.round(employees));
  const band = table.bands.find((b) => n <= b.upTo);
  if (band) return band.days;

  const last = table.bands[table.bands.length - 1];
  const extra = Math.ceil((n - last.upTo) / table.beyondCeiling.per);
  return last.days + extra * table.beyondCeiling.days;
}
