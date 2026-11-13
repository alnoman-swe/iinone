import { StyleSheet } from "@react-pdf/renderer";

/**
 * The PDF's shared vocabulary. The screen version of this document lives in
 * `app/(app)/cycles/[id]/invoices/[invoiceId]/page.tsx` and is built from the
 * same `totals()` call, so the FIGURES on the two can never disagree. The
 * spacing can, and keeping them in step is a manual job — this file is the
 * single place to do it from.
 */

export const INK = {
  ink: "#1c1b1f",
  muted: "#6b6b6b",
  rule: "#d8d8d8",
  wash: "#f5f4f2",
  red: "#b3261e",
} as const;

export const styles = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 48, fontSize: 9.5, color: INK.ink, fontFamily: "Helvetica" },

  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", borderBottomWidth: 1.5, borderBottomColor: INK.ink, paddingBottom: 14 },
  wordmark: { fontFamily: "Courier", fontSize: 15, letterSpacing: 3 },
  stamp: { fontSize: 7.5, color: INK.muted, marginTop: 3 },
  eyebrow: { fontSize: 7, letterSpacing: 1.2, color: INK.muted, textTransform: "uppercase", marginBottom: 4 },
  docTitle: { fontSize: 13, fontFamily: "Helvetica-Bold", textAlign: "right" },
  num: { fontFamily: "Courier", fontSize: 9 },

  cols: { flexDirection: "row", gap: 32, marginTop: 24 },
  col: { flex: 1 },
  orgName: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  body: { fontSize: 9, lineHeight: 1.5, color: INK.muted },

  section: { marginTop: 24 },

  thead: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK.ink, paddingBottom: 5, marginBottom: 2 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: INK.rule, paddingVertical: 6 },
  th: { fontSize: 7, letterSpacing: 1, color: INK.muted, textTransform: "uppercase" },
  cLabel: { flex: 1 },
  cQty: { width: 52, textAlign: "right" },
  cUnit: { width: 74, textAlign: "right" },
  cTax: { width: 54, textAlign: "right" },
  cAmt: { width: 84, textAlign: "right" },

  totals: { marginTop: 14, marginLeft: "auto", width: 250 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3.5 },
  grand: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: INK.ink, marginTop: 5, paddingTop: 7 },
  grandText: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  due: { flexDirection: "row", justifyContent: "space-between", backgroundColor: INK.wash, padding: 9, marginTop: 9, borderRadius: 3 },

  note: { fontSize: 7.5, color: INK.muted, lineHeight: 1.5, marginTop: 22 },
  footer: { position: "absolute", bottom: 28, left: 48, right: 48, borderTopWidth: 0.5, borderTopColor: INK.rule, paddingTop: 8, fontSize: 7, color: INK.muted, flexDirection: "row", justifyContent: "space-between" },
});

export const fmtMoney = (n: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);

export const fmtDate = (d: Date | null | undefined) =>
  // Every date on an invoice is a calendar date (UTC midnight): read it in UTC, never the server's zone.
  d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";
