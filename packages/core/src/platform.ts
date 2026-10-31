/**
 * The platform console: the operator of the SaaS looking across every
 * certification body at once. Pure, so the two decisions that matter — who is
 * an operator, and how a pile of timestamps becomes a chart — are tested
 * without a database.
 */

/**
 * Operators are named in the environment, never in the database: no tenant
 * write, however it goes wrong, can promote someone to see every tenant.
 */
export const isSuperAdmin = (email: string, allowlist = "") =>
  allowlist
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.trim().toLowerCase());

export type Bucket = { at: Date; value: number };

/**
 * `count` consecutive UTC days or months ending with the one holding `now`,
 * each summing the `value` of the points that fall inside it (1 apiece when
 * no value is given). Empty buckets are kept: a gap in a chart is a fact.
 */
export function bucket(
  points: { at: Date; value?: number }[],
  unit: "day" | "month",
  count: number,
  now = new Date(),
): Bucket[] {
  const start = (d: Date) =>
    unit === "day"
      ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
      : Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const step = (t: number, n: number) => {
    const d = new Date(t);
    return unit === "day"
      ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n)
      : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
  };

  const last = start(now);
  const out: Bucket[] = Array.from({ length: count }, (_, i) => ({
    at: new Date(step(last, i - count + 1)),
    value: 0,
  }));
  const index = new Map(out.map((b, i) => [b.at.getTime(), i]));
  for (const p of points) {
    const i = index.get(start(p.at));
    if (i !== undefined) out[i].value += p.value ?? 1;
  }
  return out;
}

/** Percent change from the earlier half of a series to the later; null when there is nothing to compare. */
export function trend(series: Bucket[]): number | null {
  const half = Math.floor(series.length / 2);
  const sum = (xs: Bucket[]) => xs.reduce((s, b) => s + b.value, 0);
  const before = sum(series.slice(0, half));
  const after = sum(series.slice(series.length - half));
  return before === 0 ? null : Math.round(((after - before) / before) * 100);
}
