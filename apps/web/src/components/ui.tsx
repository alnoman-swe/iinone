import type { ReactNode } from "react";
import Link from "next/link";
import { CaretLeft, CaretRight, CheckCircle, Info, Tray, Warning, WarningCircle } from "@/components/icons";
import { dateTimeIn, formatIn, timeIn } from "@iinone/core/timezone";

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

/** The required mark. A screen reader hears "required", not "star". */
export function Req() {
  return (
    <>
      <span aria-hidden className="ml-0.5 text-pen-red">
        *
      </span>
      <span className="sr-only"> (required)</span>
    </>
  );
}

/** The busy mark. Sized by the surrounding font, coloured by the surrounding text. */
export function Spinner({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`spinner ${className}`} />;
}

/**
 * An info dot that explains a term on hover or keyboard focus. For the rules a
 * user cannot guess (why a field is locked, what a number is derived from) —
 * not for restating a label. A screen reader hears the text in the label.
 */
export function Hint({ text, className = "" }: { text: string; className?: string }) {
  // ponytail: centred above the dot; flip/collision logic if one ever clips at a screen edge.
  return (
    <span className={`hint ${className}`}>
      <button type="button" className="hint-dot" aria-label={`About this: ${text}`}>
        <Info size={14} aria-hidden />
      </button>
      <span role="tooltip" aria-hidden className="hint-tip">
        {text}
      </span>
    </span>
  );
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
    <div className="flex items-start gap-4 px-6 pb-8 pt-2">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
        <Tray size={20} aria-hidden />
      </span>
      <p className="max-w-prose pt-3 text-sm leading-relaxed text-on-surface-variant">
        {children}
      </p>
    </div>
  );
}

/*
  ============================================================================
  Page furniture
  ============================================================================
  Every screen used to roll its own header, its own stat tile and its own
  alert box, which is why no two pages sat on the same baseline. These four
  are the whole vocabulary now — a screen composes them and stops.
*/

/**
 * The one page header. Eyebrow names the register you are in, the title names
 * the state of it, and actions always land top-right — so the primary button
 * is in the same place on every screen.
 */
export function PageHeader({
  eyebrow: _eyebrow,
  title,
  lead,
  actions,
}: {
  /** Kept for call sites; no longer printed — the nav already says where you are. */
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 max-w-2xl">
        <h1 className="page-title">{title}</h1>
        {lead && <p className="mt-1 text-sm leading-relaxed text-muted">{lead}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The one way back up out of a record. A machined pill: the arrow sits in its
    own well so it reads as a control, not a typographic tic. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="back-link no-print">
      <span className="back-link-well" aria-hidden>
        <CaretLeft size={14} />
      </span>
      {children}
    </Link>
  );
}

/** Trail back out of a nested record. Last item is the current page. */
export function Breadcrumb({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="no-print">
      <ol className="flex flex-wrap items-center gap-1 text-xs">
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <CaretRight size={13} className="text-outline" aria-hidden />}
            {item.href ? (
              <Link
                href={item.href}
                className="rounded-xs px-1 py-0.5 font-medium text-muted transition-colors hover:bg-charcoal-100 hover:text-ink"
              >
                {item.label}
              </Link>
            ) : (
              <span className="px-1 py-0.5 font-semibold text-ink" aria-current="page">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** One figure. `tone` is spent only on a number that can be wrong. */
export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: "alert";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-outline-variant bg-surface-container px-4 py-3.5 sm:px-5 sm:py-4">
      <dt className="truncate text-xs font-medium text-muted">{label}</dt>
      <dd className={`num mt-1 truncate text-xl font-semibold sm:text-2xl ${tone === "alert" ? "text-error" : "text-ink"}`}>
        {value}
      </dd>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</dl>;
}

export const CALLOUT = {
  info: { wrap: "border-iris-400/40 bg-iris-100 text-iris-900", Icon: Info, role: undefined },
  success: { wrap: "border-forest-300 bg-forest-100 text-forest-900", Icon: CheckCircle, role: "status" },
  warn: { wrap: "border-warning/30 bg-warning-container text-on-warning-container", Icon: WarningCircle, role: undefined },
  // A refusal that appears after an action has to be announced, not just shown.
  danger: { wrap: "border-error/30 bg-error-container text-on-error-container", Icon: Warning, role: "alert" },
} as const;

/**
 * A tinted notice. Tone is the whole API: the icon, border and wash all come
 * from it, so a warning cannot accidentally be dressed as an error anywhere.
 */
export function Callout({
  tone = "info",
  title,
  children,
}: {
  tone?: keyof typeof CALLOUT;
  title?: string;
  children: ReactNode;
}) {
  const { wrap, Icon, role } = CALLOUT[tone];
  return (
    <div role={role} className={`flex gap-3 rounded-xl border px-4 py-3.5 ${wrap}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? "mt-1 opacity-90" : ""}>{children}</div>
      </div>
    </div>
  );
}

/**
 * A calendar date (due, issue, expiry, audit day): stored as UTC midnight, so
 * read in UTC — the same date for every reader and on server and browser alike.
 * Never pass an instant with a clock time here; use fmtDateTime with a zone.
 */
export const fmtDate = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })
    : "—";

/**
 * A calendar day stored as UTC midnight — an audit day, not an instant — read
 * in UTC, so it is the same date to a client in New York as to one in Dhaka.
 */
export const fmtDay = (d: Date | string | null | undefined, weekday = true) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        ...(weekday ? { weekday: "short" as const } : {}),
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";

export const fmtMoney = (n: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);

/**
 * Cents shown. Proposals quote round figures; an invoice is a demand for an
 * exact amount and has to add up to the penny on screen as well as on paper.
 */
export const fmtMoneyExact = (n: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);

/** A file's size the way people say it. */
export const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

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
  ISSUED: "blue",
  PART_PAID: "amber",
  PAID: "green",
  VOID: "muted",
  FAILED: "red",
  EXPIRED: "muted",
  REQUESTED: "amber",
  COMPLETED: "green",
  CONFIRMED: "blue",
  CANCELLED: "muted",
  NO_SHOW: "red",
};

/** The date of an instant (submitted, signed, sent) as read in `zone` — the reader's, `actor.zone`. */
export const fmtDateIn = (d: Date | string | null | undefined, zone: string) =>
  d ? formatIn(zone, new Date(d), { day: "2-digit", month: "short", year: "numeric" }) : "—";

/**
 * An instant (something happened, or will, at a clock time), read in `zone` —
 * the reader's zone, `actor.zone`. Server-rendered only: Node and browsers
 * punctuate en-GB differently, so a client component takes the string as a prop.
 */
export const fmtDateTime = (d: Date | string | null | undefined, zone: string) =>
  d ? dateTimeIn(zone, new Date(d)) : "—";

/** `HH:MM` of an instant in `zone`. Digits and a colon only, so safe to render on both sides. */
export const fmtTime = (d: Date | string, zone: string) => timeIn(zone, new Date(d));

/** A currency picker. `options` comes from lib/currencies on the server; a stored code missing from it is kept selectable. */
export function CurrencySelect({
  options,
  defaultValue = "AUD",
  id = "currency",
  name = id,
}: {
  options: [code: string, name: string][];
  defaultValue?: string;
  id?: string;
  name?: string;
}) {
  const list = options.some(([c]) => c === defaultValue) ? options : [[defaultValue, defaultValue] as [string, string], ...options];
  return (
    <div className="relative">
      <select id={id} name={name} className="input appearance-none pr-10" defaultValue={defaultValue}>
        {list.map(([code, label]) => (
          <option key={code} value={code}>
            {code} · {label}
          </option>
        ))}
      </select>
      <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-muted">
        <path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
