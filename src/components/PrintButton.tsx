"use client";

export function PrintButton({ label = "Print / save PDF" }: { label?: string }) {
  return (
    <button className="btn btn-quiet" onClick={() => window.print()}>
      {label}
    </button>
  );
}
