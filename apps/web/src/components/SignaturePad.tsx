"use client";

import { useRef, useState, type PointerEvent } from "react";

const INK = "#1c1b1f";
const HEIGHT = 160;

/**
 * A box to sign in, with a finger, a pen or a mouse. Hands back a PNG data URL
 * (or null when empty) at CSS-pixel size, so the stored mark stays a few
 * kilobytes whatever the screen density.
 *
 * Drawing needs a pointer, so `adopt` writes a typed name into the box as the
 * mark instead: a keyboard or screen-reader user can sign too.
 */
export function SignaturePad({
  onChange,
  adopt,
}: {
  onChange: (png: string | null) => void;
  /** The typed name, offered as the mark for anyone who cannot draw. */
  adopt?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const blank = useRef(true);
  const [empty, setEmpty] = useState(true);

  /**
   * Sizes the backing store to the device so strokes are crisp. Lazily, on
   * first use: the pad usually mounts inside a closed dialog, where it has no
   * width yet. Resizing wipes the canvas, so it never happens over a mark.
   */
  const ctx = () => {
    const c = canvas.current!;
    const x = c.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(c.clientWidth * dpr);
    if (blank.current && c.width !== w) {
      c.width = w;
      c.height = HEIGHT * dpr;
      x.scale(dpr, dpr);
      x.lineWidth = 2.2;
      x.lineCap = "round";
      x.lineJoin = "round";
      x.strokeStyle = INK;
      x.fillStyle = INK;
    }
    return x;
  };

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  /** Re-renders at 1× and reports it. */
  const publish = () => {
    const c = canvas.current!;
    const out = document.createElement("canvas");
    out.width = c.clientWidth;
    out.height = HEIGHT;
    out.getContext("2d")!.drawImage(c, 0, 0, out.width, out.height);
    blank.current = false;
    setEmpty(false);
    onChange(out.toDataURL("image/png"));
  };

  const clear = () => {
    const c = canvas.current!;
    ctx().clearRect(0, 0, c.width, c.height);
    blank.current = true;
    setEmpty(true);
    onChange(null);
  };

  const useTyped = () => {
    if (!adopt?.trim()) return;
    const c = canvas.current!;
    blank.current = true;
    const x = ctx();
    x.clearRect(0, 0, c.width, c.height);
    x.font = `italic 34px "Brush Script MT", "Segoe Script", "Snell Roundhand", cursive`;
    x.textBaseline = "middle";
    x.fillText(adopt.trim(), 20, HEIGHT / 2, c.clientWidth - 40);
    publish();
  };

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border border-outline-variant bg-white">
        <canvas
          ref={canvas}
          aria-label="Signature box. Draw your signature here, or use your typed name below."
          role="img"
          className="block w-full touch-none cursor-crosshair"
          style={{ height: HEIGHT }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            const [x, y] = point(e);
            const g = ctx();
            g.beginPath();
            g.moveTo(x, y);
            // A tap is a dot, not nothing.
            g.lineTo(x + 0.01, y);
            g.stroke();
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const [x, y] = point(e);
            ctx().lineTo(x, y);
            ctx().stroke();
          }}
          onPointerUp={() => {
            if (!drawing.current) return;
            drawing.current = false;
            publish();
          }}
          onPointerCancel={() => (drawing.current = false)}
        />
        {/* The signing line, as on paper. Decorative: not part of the stored mark. */}
        <span aria-hidden className="pointer-events-none absolute inset-x-5 bottom-8 border-b border-dashed border-charcoal-300" />
        {empty && (
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-charcoal-500">
            Sign here
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-text btn-sm" onClick={clear} disabled={empty}>
          Clear
        </button>
        {adopt !== undefined && (
          <button type="button" className="btn-text btn-sm" onClick={useTyped} disabled={!adopt.trim()}>
            Use my typed name instead
          </button>
        )}
      </div>
    </div>
  );
}
