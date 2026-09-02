/**
 * The command palette's ranker.
 *
 * Everything findable in this product is findable by a short string somebody
 * already knows: a client's name, a cycle reference, an invoice number, a
 * finding reference. The queries live in search-server.ts; the ordering lives
 * here, pure, because "why did that come third" is the only interesting
 * question a search ever raises.
 */

export type HitKind =
  | "CYCLE"
  | "CLIENT"
  | "INVOICE"
  | "FINDING"
  | "CERTIFICATE"
  | "PERSON"
  | "PAGE"
  | "ACTION";

export type Hit = {
  id: string;
  kind: HitKind;
  title: string;
  detail: string;
  href: string;
  /** Extra text matched against but never displayed, e.g. a client's sector. */
  keywords?: string;
};

export const normalise = (s: string) => s.toLowerCase().replace(/[\s\-_/]+/g, " ").trim();

/** Separators gone entirely, so "grs0042" still finds "GRS-0042". */
const tighten = (s: string) => normalise(s).replace(/ /g, "");

/**
 * The tiers matter more than the numbers: typing a full reference should land
 * on that record and nothing else, and typing three letters should put the
 * things that *start* with them above the things that merely contain them.
 */
function tiers(t: string, q: string): number {
  if (!t || !q) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80 - Math.min(20, t.length - q.length);
  // A word-start match: "foods" should find "Acme Foods".
  if (t.includes(" " + q)) return 55;
  if (t.includes(q)) return 30;
  return 0;
}

/**
 * How well one string answers the query. Higher is better; 0 is no match.
 *
 * Tried twice: once on the spaced form, then on the squashed one. Nobody types
 * a reference back the way it is printed — "GRS-0042", "grs 0042" and
 * "grs0042" are the same search — but a match that only survives squashing is
 * a shade weaker than one that did not need it.
 */
export function score(text: string, q: string): number {
  const direct = tiers(normalise(text), normalise(q));
  if (direct > 0) return direct;
  const squashed = tiers(tighten(text), tighten(q));
  return squashed > 0 ? squashed - 5 : 0;
}

/**
 * Static destinations rank slightly below records of the same strength, so
 * typing a client's name never buries them under the page named after them.
 */
const KIND_BIAS: Record<HitKind, number> = {
  CYCLE: 6,
  CLIENT: 6,
  INVOICE: 5,
  CERTIFICATE: 5,
  FINDING: 4,
  PERSON: 3,
  ACTION: 2,
  PAGE: 0,
};

export function rank(hits: Hit[], query: string, limit = 12): Hit[] {
  const q = normalise(query);
  if (!q) return [];

  return hits
    .map((hit) => {
      // The best-matching field wins; the detail line is worth less than the
      // title, and hidden keywords less again.
      const best = Math.max(
        score(hit.title, q),
        score(hit.detail, q) * 0.7,
        hit.keywords ? score(hit.keywords, q) * 0.5 : 0,
      );
      return { hit, total: best === 0 ? 0 : best + KIND_BIAS[hit.kind] };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit)
    .map((r) => r.hit);
}

/**
 * Where you can go without a record. These are matched by the same ranker as
 * everything else, so the palette is one list rather than a menu with a search
 * box bolted to it.
 */
export const DESTINATIONS: Hit[] = [
  { id: "p-work", kind: "PAGE", title: "My work", detail: "What is waiting on you", href: "/work", keywords: "home dashboard queue today" },
  { id: "p-reviews", kind: "PAGE", title: "Reviews", detail: "Review and decision queue", href: "/reviews", keywords: "technical decision application approve" },
  { id: "p-activity", kind: "PAGE", title: "Activity", detail: "What changed", href: "/activity", keywords: "notifications feed log history" },
  { id: "p-register", kind: "PAGE", title: "Certifications", detail: "The certification register", href: "/register", keywords: "cycles register files" },
  { id: "p-clients", kind: "PAGE", title: "Clients", detail: "The client register", href: "/clients", keywords: "organisations organizations customers accounts" },
  { id: "p-audits", kind: "PAGE", title: "Audits", detail: "Visits and the surveillance horizon", href: "/audits", keywords: "stage 1 2 surveillance schedule programme visits" },
  { id: "p-findings", kind: "PAGE", title: "Findings", detail: "Corrective action register", href: "/findings", keywords: "nonconformity major minor ofi car" },
  { id: "p-diary", kind: "PAGE", title: "Diary", detail: "Appointments and booking links", href: "/appointments", keywords: "calendar meetings calls bookings" },
  { id: "p-pipeline", kind: "PAGE", title: "Pipeline", detail: "The sales board", href: "/pipeline", keywords: "leads sales board funnel deals" },
  { id: "p-invoices", kind: "PAGE", title: "Receivables", detail: "Invoices and payments", href: "/invoices", keywords: "money billing ledger outstanding" },
  { id: "p-templates", kind: "PAGE", title: "Templates", detail: "Form and document schemas", href: "/forms", keywords: "forms documents schema builder" },
  { id: "p-settings", kind: "PAGE", title: "Settings", detail: "Body, billing, fees, people", href: "/settings", keywords: "configuration admin setup preferences" },

  { id: "a-cycle", kind: "ACTION", title: "New certification cycle", detail: "Open a file for a client", href: "/register?new=1", keywords: "create add start" },
  { id: "a-client", kind: "ACTION", title: "New client", detail: "Add an organisation", href: "/clients?new=1", keywords: "create add organisation" },
  { id: "a-outbox", kind: "ACTION", title: "Invoice outbox", detail: "What has been sent", href: "/invoices/outbox", keywords: "email sent reminders dunning" },
];
