import Link from "next/link";

/** Up, down or flat against the previous half of the same window. */
export function Trend({ pct, label }: { pct: number | null; label: string }) {
  if (pct === null) return <span className="pc-trend">No prior {label}</span>;
  const dir = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  return (
    <span className="pc-trend" data-dir={dir}>
      <span aria-hidden>{dir === "up" ? "↑" : dir === "down" ? "↓" : "→"}</span>
      {Math.abs(pct)}%<span className="sr-only"> {dir} </span>
      <span className="font-normal opacity-80">vs prior {label}</span>
    </span>
  );
}

export function ShareBars({ rows }: { rows: { key: string; label: React.ReactNode; value: number; href?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5 px-6 pb-6 pt-4">
      {rows.map((r, i) => {
        const label = (
          <span className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-ink">{r.label}</span>
            <span className="num shrink-0 text-muted">{r.value.toLocaleString("en-US")}</span>
          </span>
        );
        return (
          <li key={r.key}>
            {r.href ? (
              <Link href={r.href} className="block rounded-sm hover:underline">
                {label}
              </Link>
            ) : (
              label
            )}
            <div className="pc-bar-track mt-1.5">
              <span className="pc-bar" style={{ width: `${(r.value / max) * 100}%`, "--i": i } as React.CSSProperties} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
