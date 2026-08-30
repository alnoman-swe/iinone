import type { ReactNode } from "react";

/** Plotter-pen semantics, used identically everywhere in the product. */
export const PEN = {
  red: "text-pen-red",
  blue: "text-pen-blue",
  green: "text-pen-green",
  amber: "text-pen-amber",
  ink: "text-ink",
  muted: "text-muted",
} as const;

export type Pen = keyof typeof PEN;

const WASH: Record<Pen, string> = {
  red: "bg-wash-red",
  blue: "bg-wash-blue",
  green: "bg-wash-green",
  amber: "bg-wash-amber",
  ink: "bg-ground",
  muted: "bg-ground",
};

export function Tag({ pen = "muted", children }: { pen?: Pen; children: ReactNode }) {
  return <span className={`tag ${PEN[pen]} ${WASH[pen]}`}>{children}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="eyebrow mb-1">{label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-6 text-sm text-muted">{children}</p>;
}

export const fmtDate = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

export const fmtMoney = (n: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);

export const FINDING_PEN: Record<string, Pen> = {
  MAJOR: "red",
  MINOR: "amber",
  OFI: "blue",
};

export const STATUS_PEN: Record<string, Pen> = {
  OPEN: "red",
  RESPONDED: "amber",
  VERIFIED: "blue",
  CLOSED: "green",
  DRAFT: "muted",
  APPROVED: "green",
  SENT: "blue",
  ACCEPTED: "green",
  DECLINED: "red",
  ACTIVE: "green",
  SUSPENDED: "amber",
  WITHDRAWN: "red",
  PLANNED: "blue",
  COMPLETE: "green",
  OVERDUE: "red",
  DUE_SOON: "amber",
  SCHEDULED: "blue",
  PENDING: "muted",
  TREATED: "green",
};
