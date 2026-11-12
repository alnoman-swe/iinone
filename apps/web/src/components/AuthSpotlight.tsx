"use client";

import { useEffect, useRef } from "react";

/** Lights the grid under the pointer and feeds the scene tilt. Writes CSS vars on the parent; no re-renders. */
export function Spotlight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const move = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      host.style.setProperty("--mx", `${e.clientX - r.left}px`);
      host.style.setProperty("--my", `${e.clientY - r.top}px`);
      host.style.setProperty("--px", ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3));
      host.style.setProperty("--py", ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3));
      host.dataset.lit = "";
    };
    const leave = () => {
      delete host.dataset.lit;
      host.style.setProperty("--px", "0");
      host.style.setProperty("--py", "0");
    };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, []);
  return <div ref={ref} aria-hidden className="cert-spot absolute inset-0 -z-10" />;
}
