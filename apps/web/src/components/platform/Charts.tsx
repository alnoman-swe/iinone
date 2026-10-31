"use client";

import { useEffect, useId, useRef, useState } from "react";
import { fmtValue, type Fmt } from "./format";

/**
 * The console's charts. Hand-drawn SVG and CSS rather than a chart library:
 * four forms, one series each, and the motion is the browser's own (a clip
 * that sweeps, a column that rises), so it stays at 60fps and stops entirely
 * under prefers-reduced-motion.
 *
 * Every chart carries a hidden table, so no value lives only in a tooltip.
 */

export type Point = { at: Date | string; value: number };

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const fmtAt = (at: Date | string, unit: "day" | "month") =>
  new Date(at).toLocaleDateString("en-GB", {
    ...(unit === "day" ? { day: "numeric", month: "short" } : { month: "short", year: "2-digit" }),
    timeZone: "UTC",
  });

/** A figure that counts up to itself once, when it first scrolls into view. */
export function CountUp({ value, fmt = "count", currency }: { value: number; fmt?: Fmt; currency?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || value === 0) return;
    setShown(0);
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / 1100);
        // easeOutExpo: fast off the mark, settles without a bounce.
        setShown(value * (p === 1 ? 1 : 1 - 2 ** (-10 * p)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  return (
    <span ref={ref}>
      <span aria-hidden>{fmtValue(Math.round(shown), fmt, currency)}</span>
      <span className="sr-only">{fmtValue(value, fmt, currency)}</span>
    </span>
  );
}

/**
 * Monotone cubic through the points (Fritsch–Carlson): smooth like a spline,
 * but it never overshoots, so a run of zeros stays on the baseline instead of
 * dipping below it.
 */
function monotonePath(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 2) return n ? `M${xs[0]},${ys[0]}` : "";
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const m = xs.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let p = `M${xs[0]},${ys[0]}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (xs[i + 1] - xs[i]) / 3;
    p += `C${xs[i] + dx},${ys[i] + m[i] * dx} ${xs[i + 1] - dx},${ys[i + 1] - m[i + 1] * dx} ${xs[i + 1]},${ys[i + 1]}`;
  }
  return p;
}

/** Round ceiling for the axis. Even steps, so the midpoint tick of a count is a whole number. */
function niceMax(v: number) {
  if (v <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([2, 4, 6, 8, 10].find((s) => s * p >= v) ?? 10) * p;
}

function DataTable({ points, unit, fmt, currency, caption }: { points: Point[]; unit: "day" | "month"; fmt: Fmt; currency?: string; caption: string }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <tbody>
        {points.map((p) => (
          <tr key={String(p.at)}>
            <th scope="row">{fmtAt(p.at, unit)}</th>
            <td>{fmtValue(p.value, fmt, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One series over time. Crosshair snaps to the nearest point; arrow keys walk it. */
export function AreaChart({
  points,
  unit,
  label,
  fmt = "count",
  currency,
  height = 220,
}: {
  points: Point[];
  unit: "day" | "month";
  label: string;
  fmt?: Fmt;
  currency?: string;
  height?: number;
}) {
  const W = 1000;
  const H = height;
  const pad = 8;
  const gid = useId();
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const max = niceMax(Math.max(...points.map((p) => p.value)));
  const x = (i: number) => (points.length < 2 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (v: number) => pad + (1 - v / max) * (H - pad * 2);
  const xs = points.map((_, i) => x(i));
  const ys = points.map((p) => y(p.value));
  const line = monotonePath(xs, ys);
  const area = `${line}L${W},${H}L0,${H}Z`;
  const ticks = [0, 0.5, 1].map((f) => max * f);
  const i = hover;

  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setHover(Math.round(f * (points.length - 1)));
  };

  return (
    <figure className="pc-chart" aria-label={label}>
      <div className="pc-plot" style={{ height }}>
        {/* The axis: three round ticks, hairline, recessive. */}
        {ticks.map((t) => (
          <div key={t} className="pc-grid" style={{ top: `${(y(t) / H) * 100}%` }}>
            <span>{fmtValue(t, fmt, currency, true)}</span>
          </div>
        ))}

        <div
          ref={box}
          className="pc-hit"
          tabIndex={0}
          role="img"
          aria-label={`${label}. Use the arrow keys to read each point.`}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const d = e.key === "ArrowLeft" ? -1 : 1;
            setHover((h) => Math.min(points.length - 1, Math.max(0, (h ?? points.length - 1) + (h === null ? 0 : d))));
          }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="pc-svg pc-sweep" aria-hidden>
            <defs>
              <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            <g>
              <path d={area} fill={`url(#${gid})`} />
              <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
            </g>
          </svg>

          {/* The last point, always marked: where things stand now. */}
          {points.length > 0 && (
            <span className="pc-dot pc-dot-end" style={{ left: "100%", top: `${(ys.at(-1)! / H) * 100}%` }} />
          )}

          {i !== null && points[i] && (
            <>
              <span className="pc-cross" style={{ left: `${(xs[i] / W) * 100}%` }} />
              <span className="pc-dot" style={{ left: `${(xs[i] / W) * 100}%`, top: `${(ys[i] / H) * 100}%` }} />
              <span
                className="pc-tip"
                data-flip={xs[i] / W > 0.7 || undefined}
                style={{ left: `${(xs[i] / W) * 100}%` }}
                aria-live="polite"
              >
                <span className="pc-tip-at">{fmtAt(points[i].at, unit)}</span>
                <span className="pc-tip-val">{fmtValue(points[i].value, fmt, currency)}</span>
              </span>
            </>
          )}
        </div>
      </div>
      <div className="pc-axis-x" aria-hidden>
        <span>{points[0] && fmtAt(points[0].at, unit)}</span>
        <span>{points.length > 2 && fmtAt(points[Math.floor(points.length / 2)].at, unit)}</span>
        <span>{points.at(-1) && fmtAt(points.at(-1)!.at, unit)}</span>
      </div>
      <DataTable points={points} unit={unit} fmt={fmt} currency={currency} caption={label} />
    </figure>
  );
}

/** Counts per period. Columns rise in sequence; each one is its own hover/focus target. */
export function ColumnChart({ points, unit, label, height = 160 }: { points: Point[]; unit: "day" | "month"; label: string; height?: number }) {
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  return (
    <figure className="pc-chart" aria-label={label}>
      <div className="pc-plot" style={{ height }}>
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="pc-grid" style={{ top: `${(1 - f) * 100}%` }}>
            <span>{fmtValue(max * f, "count", undefined, true)}</span>
          </div>
        ))}
        <div className="pc-cols">
          {points.map((p, i) => (
            <div key={String(p.at)} className="pc-col-slot" tabIndex={0} aria-label={`${fmtAt(p.at, unit)}: ${p.value}`}>
              <span
                className="pc-col"
                style={{ height: `${(p.value / max) * 100}%`, "--i": i } as React.CSSProperties}
              />
              <span className="pc-tip pc-tip-col" style={{ bottom: `calc(${(p.value / max) * 100}% + 0.5rem)` }}>
                <span className="pc-tip-at">{fmtAt(p.at, unit)}</span>
                <span className="pc-tip-val">{p.value}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="pc-axis-x" aria-hidden>
        <span>{points[0] && fmtAt(points[0].at, unit)}</span>
        <span>{points.at(-1) && fmtAt(points.at(-1)!.at, unit)}</span>
      </div>
      <DataTable points={points} unit={unit} fmt="count" caption={label} />
    </figure>
  );
}

/** Fourteen days in a table cell. Shape only; the row's own numbers carry the values. */
export function Sparkline({ values }: { values: number[] }) {
  const W = 96;
  const H = 24;
  const max = Math.max(1, ...values);
  const xs = values.map((_, i) => (i / Math.max(1, values.length - 1)) * W);
  const ys = values.map((v) => 2 + (1 - v / max) * (H - 4));
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="pc-spark" role="img" aria-label={`${total} events in 14 days`}>
      <path d={monotonePath(xs, ys)} pathLength={1} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx={xs.at(-1)} cy={ys.at(-1)} r="2.5" fill="currentColor" />
    </svg>
  );
}
