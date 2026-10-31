/** Shared by the server pages and the client charts, so it must not live in a "use client" module. */

export type Fmt = "count" | "money";

export function fmtValue(n: number, fmt: Fmt = "count", currency = "USD", compact = false) {
  return new Intl.NumberFormat("en-US", {
    ...(fmt === "money" ? { style: "currency" as const, currency } : {}),
    ...(compact || Math.abs(n) >= 100_000 ? { notation: "compact" as const } : {}),
    // Both set: currency defaults min to 2, and Node and browsers clamp it differently, which breaks hydration.
    minimumFractionDigits: 0,
    maximumFractionDigits: compact ? 1 : 0,
  }).format(n);
}
