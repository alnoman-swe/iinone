import { TABLES, type Band, type SchemeTable } from "./tables.ts";
import type { SchemeId } from "./types.ts";

/**
 * The shipped IAF tables are the baseline. A certification body may sign one
 * off against its controlled copy, and may deliberately deviate from it. Both
 * live in the database; neither edits the baseline, so the published reference
 * values are always still there to diff against.
 *
 * Nothing here touches Prisma — the same split `portal.ts` and `portal-server.ts`
 * use, so the merge rules can be tested without a database.
 */

/** The database row, narrowed to what the merge actually reads. */
export type TableConfig = {
  scheme: string;
  verifiedAt: Date | null;
  controlledCopy: string;
  bandOverrides: string;
};

/**
 * Overrides replace the whole band array rather than patching single bands. A
 * duration table is checked against a controlled copy as a unit; letting a
 * partial edit through would produce a table that matches no published
 * document while still looking signed off.
 */
export function parseBands(json: string): Band[] | null {
  if (!json.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return validateBands(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Ascending thresholds, positive durations, at least one band. */
export function validateBands(value: unknown): value is Band[] {
  if (!Array.isArray(value) || value.length === 0) return false;

  let previous = 0;
  for (const band of value) {
    if (typeof band !== "object" || band === null) return false;
    const { upTo, days } = band as Band;
    if (typeof upTo !== "number" || typeof days !== "number") return false;
    if (!Number.isFinite(upTo) || !Number.isFinite(days)) return false;
    if (upTo <= previous || days <= 0) return false;
    previous = upTo;
  }
  return true;
}

/**
 * Baseline merged with one scheme's configuration.
 *
 * A malformed override resolves to the baseline instead of throwing. A bad
 * settings row must not be able to take down the APR screen, and
 * baseline-carrying-a-warning is both the safe reading and what the app does
 * today.
 */
export function resolveTable(base: SchemeTable, cfg?: TableConfig): SchemeTable {
  if (!cfg) return base;

  const bands = parseBands(cfg.bandOverrides);
  return {
    ...base,
    bands: bands ?? base.bands,
    verified: cfg.verifiedAt !== null,
    notes: cfg.controlledCopy ? `Verified against ${cfg.controlledCopy}` : base.notes,
  };
}

/** All six tables, ready to hand to `computeAudit`. */
export function resolveTables(cfgs: TableConfig[]): Record<SchemeId, SchemeTable> {
  const byScheme = new Map(cfgs.map((c) => [c.scheme, c]));
  const out = {} as Record<SchemeId, SchemeTable>;

  for (const id of Object.keys(TABLES) as SchemeId[]) {
    out[id] = resolveTable(TABLES[id], byScheme.get(id));
  }
  return out;
}

export type BandDiffRow = {
  upTo: number;
  baseline: number | null;
  inUse: number | null;
  changed: boolean;
};

/**
 * Per-band comparison for the editor. Bands are matched on their `upTo`
 * threshold, so an override that adds or removes a band shows the gap rather
 * than silently shifting every row beneath it.
 */
export function bandDiff(base: SchemeTable, resolved: SchemeTable): BandDiffRow[] {
  const baseline = new Map(base.bands.map((b) => [b.upTo, b.days]));
  const inUse = new Map(resolved.bands.map((b) => [b.upTo, b.days]));

  return [...new Set([...baseline.keys(), ...inUse.keys()])]
    .sort((a, b) => a - b)
    .map((upTo) => {
      const from = baseline.get(upTo) ?? null;
      const to = inUse.get(upTo) ?? null;
      return { upTo, baseline: from, inUse: to, changed: from !== to };
    });
}
