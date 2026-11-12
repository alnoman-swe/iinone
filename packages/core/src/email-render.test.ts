import test from "node:test";
import assert from "node:assert/strict";

import { renderAppointmentEmail, renderAuditNoticeEmail, renderInvoiceEmail, renderReceiptEmail, renderReminderEmail } from "./email-render.ts";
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

test("an audit notice lists each agreed day, which need not be consecutive", () => {
  const notice = {
    organizationName: "Bengal <Textiles>",
    cycleReference: "IINONE-2026-0001",
    label: "Surveillance audit 1",
    dueDate: new Date("2026-04-10T00:00:00Z"),
    days: [
      { date: new Date("2026-03-02T00:00:00Z"), days: 1, site: "Head office" },
      { date: new Date("2026-03-09T00:00:00Z"), days: 0.5, site: "" },
    ],
    issuerName: "GRS Certification",
    issuerFooter: "Accredited",
  };
  const { subject, bodyHtml } = renderAuditNoticeEmail(notice, "M6", "https://x.test/portal/c1");
  assert.match(subject, /Surveillance audit 1 due by 10 Apr 2026 — six months to plan/);
  assert.match(bodyHtml, /Mon, 02 Mar 2026/);
  assert.match(bodyHtml, /Remote \/ to be confirmed/);
  assert.match(bodyHtml, /1\.5 audit days/);
  assert.match(bodyHtml, /Bengal &lt;Textiles&gt;/);
  assert.match(bodyHtml, /https:\/\/x\.test\/portal\/c1/);
  assert.match(renderAuditNoticeEmail({ ...notice, days: [] }, "M3").bodyHtml, /To be agreed/);
});

test("a booking confirmation names the certification body, never the platform", () => {
  const { bodyHtml } = renderAppointmentEmail({
    title: "Intro", kindLabel: "Discovery call", when: "4 Mar 2030 14:30", zone: "UTC", durationMins: 30,
    location: "", withWhom: "", contactName: "Gil", issuerName: "Acme & Co", issuerFooter: "Acme · ISO/IEC 17021-1",
  });
  assert.match(bodyHtml, /with Acme &amp; Co is confirmed/);
  assert.doesNotMatch(bodyHtml, /IINONE/);
});

test("appeal and complaint letters carry the reference, escape what people typed, and say who decides", async () => {
  const { renderCaseEmail } = await import("./email-render.ts");
  const c = { reference: "APL-2026-001", kind: "APPEAL", subject: "Major S2-01 <disputed>", recipientName: "Laila", issuerName: "GRS", issuerFooter: "GRS Ltd" };
  const received = renderCaseEmail(c, "RECEIVED");
  assert.match(received.subject, /APL-2026-001: we have received your appeal/);
  assert.match(received.bodyHtml, /not involved in the matter/);
  assert.ok(received.bodyHtml.includes("&lt;disputed&gt;") && !received.bodyHtml.includes("<disputed>"));
  const decided = renderCaseEmail({ ...c, outcomeLabel: "Upheld", message: "The paper records were adequate." }, "DECIDED");
  assert.match(decided.bodyHtml, /Upheld/);
  assert.match(renderCaseEmail(c, "CLOSED").bodyHtml, /formal notice/);
  assert.match(renderCaseEmail({ ...c, kind: "COMPLAINT" }, "REFERRAL").bodyHtml, /9\.8\.4/);
});

test("the audit plan email names the team and the right to object", async () => {
  const { renderAuditPlanEmail } = await import("./email-render.ts");
  const m = renderAuditPlanEmail({ organizationName: "Nile", cycleReference: "C-1", label: "Surveillance audit", dates: "1–2 March 2027", team: [{ name: "Kamal", role: "Team leader" }], issuerName: "GRS", issuerFooter: "" }, "https://x/portal");
  assert.match(m.bodyHtml, /Kamal — Team leader/);
  assert.match(m.bodyHtml, /object to any member/);
});

test("each certification body's emails carry only its own name, footer and links", async () => {
  const { renderAuthEmail } = await import("./email-render.ts");
  const { issuerOf } = await import("./issuer.ts");
  const { payUrl, signInUrl } = await import("./routes.ts");
  const base = { legalName: "", accreditationNo: "", address: "", country: "", phone: "", website: "", companyRegNo: "", taxRegNo: "", remitTo: "", baseCurrency: "USD", dayRate: 0, travelDaysPerVisit: 0, travelDayRate: 0, expensesPerVisit: 0, annualFee: 0, applicationFee: 0, certificateFee: 0, annualIncreasePercent: 0 };
  const bodies = [
    { slug: "acme", b: issuerOf({ ...base, tradingName: "Acme Cert", accreditationBody: "UKAS", email: "hello@acme.test" }) },
    { slug: "zeta", b: issuerOf({ ...base, tradingName: "Zeta Assurance", accreditationBody: "", email: "desk@zeta.test" }) },
  ];
  for (const [i, { slug, b }] of bodies.entries()) {
    const other = bodies[1 - i].b;
    const sender = { issuerName: b.name, issuerFooter: b.footer };
    const mails = [
      renderInvoiceEmail({ ...inv, ...sender }, payUrl(slug, "tok")),
      renderAuthEmail({ recipientName: "Ann", kind: "INVITE", ...sender }, "https://x.test/set-password/t"),
      renderAuthEmail({ recipientName: "Ann", kind: "RESET", ...sender }, "https://x.test/set-password/t"),
    ];
    for (const m of mails) {
      assert.match(m.bodyHtml, new RegExp(b.name));
      assert.ok(m.bodyHtml.includes(b.footer.split(" · ").at(-1)!), "footer has the body's contact");
      assert.doesNotMatch(m.subject + m.bodyHtml, new RegExp(other.name));
      assert.doesNotMatch(m.subject + m.bodyHtml, /IINONE\b(?!\/|-)/);
    }
    assert.match(mails[0].bodyHtml, new RegExp(`/${slug}/pay/tok`));
  }
  assert.match(signInUrl("/portal/c1/audits"), /\/login\?next=%2Fportal%2Fc1%2Faudits$/);
});

test("names people typed cannot inject HTML into the shell", async () => {
  const { renderAuthEmail } = await import("./email-render.ts");
  const evil = { ...inv, organizationName: "<img src=x onerror=1>", issuerName: "A&B <script>", issuerFooter: "<b>f</b>" };
  for (const m of [renderInvoiceEmail(evil), renderReceiptEmail(evil, 1), renderAuthEmail({ recipientName: "<i>x</i>", kind: "INVITE", issuerName: evil.issuerName, issuerFooter: evil.issuerFooter }, "https://x.test/\"onclick=1")]) {
    assert.doesNotMatch(m.bodyHtml, /<img|<script|<b>|<i>|"onclick/);
    assert.match(m.bodyHtml, /A&amp;B &lt;script&gt;/);
  }
});
