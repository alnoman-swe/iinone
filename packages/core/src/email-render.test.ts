import test from "node:test";
import assert from "node:assert/strict";

import { renderInvoiceEmail, renderReceiptEmail, renderReminderEmail } from "./email-render.ts";
import { STEPS } from "./dunning.ts";

const inv = {
  number: "IINONE/INV/2026/0003",
  kind: "INVOICE",
  currency: "USD",
  total: 3246.25,
  balance: 1246.25,
  dueDate: new Date("2026-02-01T00:00:00.000Z"),
  organizationName: "Bengal Textiles Ltd",
  cycleReference: "IINONE-2026-0001",
  issuerName: "GRS Certification",
  issuerFooter: "Global Registrar Services Ltd · Accredited by UKAS · 0142 to ISO/IEC 17021-1",
};

test("the invoice email names the document, the amount and the file", () => {
  const { subject, bodyHtml } = renderInvoiceEmail(inv);
  assert.match(subject, /IINONE\/INV\/2026\/0003/);
  assert.match(subject, /\$3,246\.25/);
  assert.match(bodyHtml, /Bengal Textiles Ltd/);
  assert.match(bodyHtml, /IINONE-2026-0001/);
  assert.match(bodyHtml, /01 Feb 2026/);
});

test("every email is signed by the configured certification body, not the product", () => {
  const { subject, bodyHtml } = renderInvoiceEmail(inv);
  assert.match(subject, /from GRS Certification/);
  assert.match(bodyHtml, /GRS Certification/);
  assert.match(bodyHtml, /Accredited by UKAS/);
  assert.doesNotMatch(bodyHtml, /IINONE\b(?!\/|-)/);
});

test("a pay link is rendered only when one is supplied", () => {
  assert.doesNotMatch(renderInvoiceEmail(inv).bodyHtml, /Pay this invoice/);
  assert.match(renderInvoiceEmail(inv, "https://x.test/pay/abc").bodyHtml, /https:\/\/x\.test\/pay\/abc/);
});

test("a credit note reads as a credit note and is never asked to be paid", () => {
  const note = { ...inv, kind: "CREDIT_NOTE", number: "IINONE/CN/2026/0001", total: -500 };
  const { subject, bodyHtml } = renderInvoiceEmail(note, "https://x.test/pay/abc");
  assert.match(subject, /^Credit note/);
  assert.doesNotMatch(subject, /-\$/, "no negative sign shown to the client");
  assert.match(bodyHtml, /\$500\.00/);
  assert.doesNotMatch(bodyHtml, /Pay this invoice/, "a credit note gets no pay button");
  assert.doesNotMatch(bodyHtml, /Payment due/);
});

test("reminder subjects substitute the number and due date", () => {
  for (const step of STEPS) {
    const { subject } = renderReminderEmail(inv, step);
    assert.doesNotMatch(subject, /\{/, `${step.key} left a placeholder unsubstituted`);
    assert.match(subject, /IINONE\/INV\/2026\/0003/);
  }
});

test("reminder tone escalates from courtesy to final", () => {
  const body = (key: string) =>
    renderReminderEmail(inv, STEPS.find((s) => s.key === key)!).bodyHtml;

  assert.match(body("BEFORE_7"), /courtesy reminder/i);
  assert.match(body("AFTER_30"), /remains unpaid/i);
  assert.match(body("AFTER_60"), /final reminder/i);
});

test("a reminder shows the outstanding balance, not just the total", () => {
  const html = renderReminderEmail(inv, STEPS[2]).bodyHtml;
  assert.match(html, /\$1,246\.25/, "outstanding");
  assert.match(html, /\$3,246\.25/, "invoice total");
});

test("the receipt states what landed and what is left", () => {
  const { subject, bodyHtml } = renderReceiptEmail(inv, 2000);
  assert.match(subject, /Payment received/);
  assert.match(bodyHtml, /\$2,000\.00/);
  assert.match(bodyHtml, /\$1,246\.25/);
});
