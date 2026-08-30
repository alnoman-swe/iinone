import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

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

/* Each pen's tonal container — the chip's fill. */
const WASH: Record<Pen, string> = {
  red: "bg-wash-red",
  blue: "bg-wash-blue",
  green: "bg-wash-green",
  amber: "bg-wash-amber",
  ink: "bg-surface-container-low",
  muted: "bg-surface-container-low",
};

export function Tag({ pen = "muted", children }: { pen?: Pen; children: ReactNode }) {
  return <span className={`tag ${PEN[pen]} ${WASH[pen]}`}>{children}</span>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="eyebrow mb-1.5">{label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 px-7 pb-8 pt-2">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary-container text-on-secondary-container">
        <Inbox size={20} strokeWidth={2} aria-hidden />
      </span>
      <p className="max-w-prose pt-3 text-sm leading-relaxed text-on-surface-variant">
        {children}
      </p>
    </div>
  );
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
