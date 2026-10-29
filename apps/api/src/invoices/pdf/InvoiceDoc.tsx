import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { Totals } from "@iinone/core/invoice";
import { fmtDate, fmtMoney, INK, styles } from "./theme.js";

/**
 * The invoice as a PDF. Deliberately a second rendering of the same data rather
 * than a screenshot of the HTML page: figures come from the same `totals()`
 * call, so only the layout is duplicated, never the arithmetic.
 */

/** The issuing certification body, from Settings → Certification body. */
export type DocIssuer = {
  name: string;
  legalName: string;
  accreditation: string;
  address: string;
  contact: string;
  registrations: string;
  remitTo: string;
};

export type DocInvoice = {
  number: string | null;
  kind: string;
  title: string;
  notes: string;
  currency: string;
  issueDate: Date | null;
  dueDate: Date | null;
  lines: { label: string; qty: number; unit: number; taxRate: number }[];
  payments: { amount: number; receivedAt: Date; method: string; reference: string }[];
  organization: { name: string; address: string; country: string; contactName: string };
  cycleReference: string;
  scopeStatement: string;
};

export function InvoiceDoc({
  invoice,
  issuer,
  totals,
}: {
  invoice: DocInvoice;
  issuer: DocIssuer;
  totals: Totals;
}) {
  const credit = invoice.kind === "CREDIT_NOTE";
  const c = invoice.currency;
  const heading = credit ? "Credit note" : "Invoice";

  return (
    <Document
      title={`${heading} ${invoice.number ?? "draft"}`}
      author={issuer.name}
      subject={`${heading} for ${invoice.organization.name}`}
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={{ maxWidth: 300 }}>
            <Text style={styles.wordmark}>{issuer.name}</Text>
            <Text style={styles.stamp}>{issuer.accreditation}</Text>
            {issuer.address ? <Text style={[styles.body, { marginTop: 6 }]}>{issuer.address}</Text> : null}
            {issuer.contact ? <Text style={styles.body}>{issuer.contact}</Text> : null}
          </View>
          <View>
            <Text style={styles.docTitle}>{heading}</Text>
            <Text style={[styles.num, { textAlign: "right", marginTop: 3 }]}>
              {invoice.number ?? "DRAFT"}
            </Text>
            <Text style={[styles.stamp, { textAlign: "right" }]}>
              Issued {fmtDate(invoice.issueDate)}
            </Text>
          </View>
        </View>

        <View style={styles.cols}>
          <View style={styles.col}>
            <Text style={styles.eyebrow}>{credit ? "Credited to" : "Billed to"}</Text>
            <Text style={styles.orgName}>{invoice.organization.name}</Text>
            <Text style={styles.body}>
              {invoice.organization.address}
              {invoice.organization.country ? `\n${invoice.organization.country}` : ""}
            </Text>
            {invoice.organization.contactName ? (
              <Text style={[styles.body, { marginTop: 6 }]}>
                Attn: {invoice.organization.contactName}
              </Text>
            ) : null}
          </View>

          <View style={styles.col}>
            <Text style={styles.eyebrow}>Details</Text>
            {(
              [
                ["Certification file", invoice.cycleReference],
                [heading + " date", fmtDate(invoice.issueDate)],
                ...(credit ? [] : [["Payment due", fmtDate(invoice.dueDate)]]),
              ] as [string, string][]
            ).map(([k, v]) => (
              <View key={k} style={styles.totalRow}>
                <Text style={styles.body}>{k}</Text>
                <Text style={styles.num}>{v}</Text>
              </View>
            ))}
          </View>
        </View>

        {invoice.title ? (
          <View style={styles.section}>
            <Text style={styles.eyebrow}>For</Text>
            <Text style={{ fontSize: 10 }}>{invoice.title}</Text>
            {invoice.scopeStatement ? (
              <Text style={[styles.body, { marginTop: 4 }]}>{invoice.scopeStatement}</Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.thead}>
            <Text style={[styles.th, styles.cLabel]}>Description</Text>
            <Text style={[styles.th, styles.cQty]}>Qty</Text>
            <Text style={[styles.th, styles.cUnit]}>Unit</Text>
            <Text style={[styles.th, styles.cTax]}>Tax</Text>
            <Text style={[styles.th, styles.cAmt]}>Amount</Text>
          </View>

          {invoice.lines.map((l, i) => (
            <View key={i} style={styles.tr}>
              <Text style={styles.cLabel}>{l.label}</Text>
              <Text style={[styles.num, styles.cQty]}>{l.qty}</Text>
              <Text style={[styles.num, styles.cUnit]}>{fmtMoney(l.unit, c)}</Text>
              <Text style={[styles.num, styles.cTax]}>{l.taxRate ? `${l.taxRate}%` : "—"}</Text>
              <Text style={[styles.num, styles.cAmt]}>{fmtMoney(l.qty * l.unit, c)}</Text>
            </View>
          ))}

          <View style={styles.totals}>
            <View style={styles.totalRow}>
              <Text style={styles.body}>Subtotal</Text>
              <Text style={styles.num}>{fmtMoney(totals.subtotal, c)}</Text>
            </View>

            {totals.taxByRate.map((b) => (
              <View key={b.rate} style={styles.totalRow}>
                <Text style={styles.body}>
                  {b.label} {b.rate}% on {fmtMoney(b.base, c)}
                </Text>
                <Text style={styles.num}>{fmtMoney(b.tax, c)}</Text>
              </View>
            ))}

            <View style={styles.grand}>
              <Text style={styles.grandText}>Total</Text>
              <Text style={styles.grandText}>{fmtMoney(totals.total, c)}</Text>
            </View>

            {totals.paid !== 0 && (
              <>
                <View style={styles.totalRow}>
                  <Text style={styles.body}>Paid to date</Text>
                  <Text style={styles.num}>{fmtMoney(totals.paid, c)}</Text>
                </View>
                <View style={styles.due}>
                  <Text style={{ fontFamily: "Helvetica-Bold" }}>Balance due</Text>
                  <Text style={{ fontFamily: "Helvetica-Bold" }}>
                    {fmtMoney(totals.balance, c)}
                  </Text>
                </View>
              </>
            )}
          </View>
        </View>

        {invoice.payments.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.eyebrow}>Payments received</Text>
            {invoice.payments.map((p, i) => (
              <View key={i} style={styles.tr}>
                <Text style={styles.cLabel}>
                  {fmtDate(p.receivedAt)} · {p.method.replace(/_/g, " ").toLowerCase()}
                  {p.reference ? ` · ${p.reference}` : ""}
                </Text>
                <Text style={[styles.num, styles.cAmt]}>{fmtMoney(p.amount, c)}</Text>
              </View>
            ))}
          </View>
        )}

        {!credit && (issuer.remitTo || issuer.registrations) ? (
          <View style={[styles.section, { flexDirection: "row", gap: 32 }]}>
            {issuer.remitTo ? (
              <View style={styles.col}>
                <Text style={styles.eyebrow}>Remit to</Text>
                <Text style={[styles.body, { color: INK.ink }]}>{issuer.remitTo}</Text>
              </View>
            ) : null}
            {issuer.registrations ? (
              <View style={styles.col}>
                <Text style={styles.eyebrow}>{issuer.legalName || issuer.name}</Text>
                <Text style={styles.body}>{issuer.registrations}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <Text style={styles.note}>
          {invoice.notes ||
            (credit
              ? "This credit note has been applied to your account. No payment is due."
              : `Payment is due by ${fmtDate(invoice.dueDate)}. Please quote ${invoice.number ?? "the invoice number"} with your remittance. Fees are as set out in the accepted proposal for this certification cycle.`)}
        </Text>

        <View style={styles.footer} fixed>
          <Text>{issuer.legalName || issuer.name} · {invoice.cycleReference}</Text>
          <Text
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}
