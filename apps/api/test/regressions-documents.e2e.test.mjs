import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { hashPassword } from "@iinone/core/auth";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";

/** Bug repros: documents, forms, proposals, invoicing. Each test asserts the CORRECT behaviour. */
const schema = `test_zzdoc_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app, db, base, admin, slug;
const SIGNATURE = `data:image/png;base64,${Buffer.from("a drawn signature").toString("base64")}`;

const call = (method, path, body, cookie = admin) =>
  fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie: cookie ?? "" },
    body: body && JSON.stringify(body),
  });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(";")[0];

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await call("POST", "/auth/signup", { bodyName: "Doc Cert", name: "Dee", email: "dee@doc.example", password: "password1" });
  admin = cookieOf(res);
  slug = (await db.certificationBody.findFirstOrThrow()).slug;
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

let n = 0;
async function newCycle(name = `Client ${++n}`) {
  const { id } = await (await call("POST", "/cycles", { name })).json();
  return id;
}

async function clientOf(cycleId) {
  const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId }, include: { organization: true } });
  const email = `c${++n}@client.example`;
  await db.user.create({
    data: { bodyId: cycle.bodyId, organizationId: cycle.organizationId, name: "Cli", email, roles: "CLIENT", passwordHash: await hashPassword("password1") },
  });
  return cookieOf(await call("POST", "/auth/login", { email, password: "password1" }, ""));
}

const input = { schemes: [{ scheme: "ISO9001", complexity: "MEDIUM" }], sites: [], shifts: { count: 1, identical: true }, adjustments: [], integrated: false };
const feeInput = (dayRate = 800) => ({ currency: "USD", dayRate, travelDaysPerVisit: 0, travelDayRate: 0, expensesPerVisit: 150, annualFee: 300, applicationFee: 250, certificateFee: 200 });

/** Approve an APR at `dayRate` and send a proposal priced from it. */
async function sentProposal(cycleId, dayRate = 800) {
  assert.equal((await call("PUT", `/cycles/${cycleId}/apr`, { input, feeInput: feeInput(dayRate) })).status < 300, true);
  const apr = await db.apr.findFirstOrThrow({ where: { cycleId, status: "DRAFT" }, orderBy: { version: "desc" } });
  assert.ok((await call("POST", `/aprs/${apr.id}/approve`)).ok);
  assert.ok((await call("POST", `/cycles/${cycleId}/proposals`)).ok);
  const p = await db.proposal.findFirstOrThrow({ where: { cycleId }, orderBy: { version: "desc" } });
  assert.ok((await call("POST", `/proposals/${p.id}/status`, { status: "SENT" })).ok);
  return p;
}

const accept = (id, cookie) =>
  call("POST", `/portal/proposals/${id}/decide`, { decision: "ACCEPTED", signerName: "Cli Ent", signerTitle: "MD", signature: SIGNATURE, consent: true }, cookie);

/** An issued ad-hoc invoice with the given lines. */
async function issuedInvoice(cycleId, lines = [{ label: "Audit", qty: 1, unit: 1000, taxRate: 0 }], extra = {}) {
  const { id } = await (await call("POST", `/cycles/${cycleId}/invoices`)).json();
  assert.ok((await call("PUT", `/invoices/${id}`, { title: "T", lines, ...extra })).ok);
  const r = await call("POST", `/invoices/${id}/issue`);
  assert.ok(r.ok, `issue ${r.status} ${await r.clone().text()}`);
  return id;
}
const row = async (id) => {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id } });
  const { rows } = await (await call("GET", `/cycles/${inv.cycleId}/invoices`)).json();
  return rows.find((r) => r.invoice.id === id);
};

// ------------------------------------------------------------------ proposals

test("BUG: the portal accepts a proposal past its validity date (staff path refuses it)", async () => {
  const cycleId = await newCycle();
  const client = await clientOf(cycleId);
  const p = await sentProposal(cycleId);
  await db.proposal.update({ where: { id: p.id }, data: { validUntil: new Date("2020-01-01") } });
  const res = await accept(p.id, client);
  assert.equal(res.status, 400, "an expired proposal must not be signable");
});

test("BUG: a superseded proposal can still be signed, and both versions draft invoices", async () => {
  const cycleId = await newCycle();
  const client = await clientOf(cycleId);
  const v1 = await sentProposal(cycleId, 800);
  const v2 = await sentProposal(cycleId, 1200); // price changed: new APR, new proposal
  assert.notEqual(v1.id, v2.id);
  const r1 = await accept(v1.id, client);
  const r2 = await accept(v2.id, client);
  const accepted = await db.proposal.count({ where: { cycleId, status: "ACCEPTED" } });
  const invoices = await db.invoice.findMany({ where: { cycleId }, select: { proposalId: true, scheduleYear: true, scheduleStage: true } });
  const keys = invoices.map((i) => `${i.scheduleYear}:${i.scheduleStage}`);
  assert.ok(r1.status === 400 || r2.status === 400, `v1 ${r1.status}, v2 ${r2.status}: only one version may be accepted`);
  assert.equal(accepted, 1, `${accepted} accepted proposals on one cycle`);
  assert.equal(new Set(keys).size, keys.length, `duplicate schedule invoices: ${keys.join(" ")}`);
});

// -------------------------------------------------------------------- forms

test("BUG: an application with every required field blank can be submitted", async () => {
  const cycleId = await newCycle();
  const client = await clientOf(cycleId);
  assert.equal((await call("POST", `/cycles/${cycleId}/transition`, { to: "APPLICATION" })).status, 204);
  assert.equal((await call("PUT", `/cycles/${cycleId}/forms/application`, { data: {} }, client)).status, 204);
  const res = await call("POST", `/cycles/${cycleId}/forms/application/submit`, {}, client);
  const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
  assert.equal(res.status, 400, "required fields (legal name, registration no, address…) are missing");
  assert.equal(cycle.state, "APPLICATION");
});

test("BUG: a per-visit form accepts another cycle's visit as its scope and sends that client a plan", async () => {
  const a = await newCycle("Alpha Ltd");
  const b = await newCycle("Bravo Ltd");
  await db.organization.updateMany({ where: { name: "Bravo Ltd" }, data: { contactEmail: "bravo@b.example" } });
  assert.ok((await call("POST", `/cycles/${b}/audits`, { type: "STAGE1" })).ok);
  const visitB = await db.auditEvent.findFirstOrThrow({ where: { cycleId: b } });
  const save = await call("PUT", `/cycles/${a}/forms/audit-plan`, { data: { note: "Alpha's plan" }, scope: visitB.id });
  const submit = await call("POST", `/cycles/${a}/forms/audit-plan/submit`, { scope: visitB.id });
  const after = await db.auditEvent.findUniqueOrThrow({ where: { id: visitB.id } });
  assert.ok(save.status >= 400 || submit.status >= 400, `save ${save.status}, submit ${submit.status}`);
  assert.equal(after.planSentAt, null, "cycle B's visit was marked as having its plan sent from cycle A's form");
});

test("BUG: submitting an already-submitted form re-freezes it as a new version without a reopen", async () => {
  const cycleId = await newCycle();
  assert.equal((await call("POST", `/cycles/${cycleId}/transition`, { to: "APPLICATION" })).status, 204);
  await call("PUT", `/cycles/${cycleId}/forms/application`, { data: { legalName: "X" } });
  assert.equal((await call("POST", `/cycles/${cycleId}/forms/application/submit`, {})).status, 204);
  const again = await call("POST", `/cycles/${cycleId}/forms/application/submit`, {});
  const versions = await db.document.count({ where: { cycleId, type: "FORM:application" } });
  assert.equal(again.status, 400, "already submitted");
  assert.equal(versions, 1);
});

// ------------------------------------------------------------------ invoices

test("BUG: a pay link still settles after the invoice is voided", async () => {
  const cycleId = await newCycle();
  const id = await issuedInvoice(cycleId);
  const { url } = await (await call("POST", `/invoices/${id}/intent`)).json();
  const token = url.split("/").pop();
  assert.ok((await call("POST", `/invoices/${id}/void`, { reason: "raised in error" })).ok);
  const res = await call("POST", `/pay/${slug}/${token}/settle`, undefined, "");
  const payments = await db.payment.count({ where: { invoiceId: id } });
  assert.equal(res.status, 400, "a voided invoice must not take money");
  assert.equal(payments, 0);
});

test("BUG: a pay link minted before a bank transfer settles again — invoice paid twice", async () => {
  const cycleId = await newCycle();
  const id = await issuedInvoice(cycleId);
  const { url } = await (await call("POST", `/invoices/${id}/intent`)).json();
  const token = url.split("/").pop();
  assert.ok((await call("POST", `/invoices/${id}/payments`, { amount: 1000 })).ok);
  await call("POST", `/pay/${slug}/${token}/settle`, undefined, "");
  const r = await row(id);
  assert.equal(r.totals.paid, 1000, `paid ${r.totals.paid} on a 1000 invoice (balance ${r.totals.balance})`);
});

test("BUG: an invoice can be credited in full twice", async () => {
  const cycleId = await newCycle();
  const id = await issuedInvoice(cycleId);
  const cn1 = (await (await call("POST", `/invoices/${id}/credit-note`)).json()).id;
  const cn2 = (await (await call("POST", `/invoices/${id}/credit-note`)).json()).id;
  const i1 = await call("POST", `/invoices/${cn1}/issue`);
  const i2 = await call("POST", `/invoices/${cn2}/issue`);
  assert.ok(i1.ok);
  const credited = await db.invoice.count({ where: { creditsInvoiceId: id, status: "ISSUED" } });
  assert.equal(i2.status, 400, "nothing left to credit");
  assert.equal(credited, 1, `${credited} full credit notes issued against one 1000 invoice`);
});

test("BUG: issuing a credit note against a voided invoice posts an offset payment onto the void", async () => {
  const cycleId = await newCycle();
  const id = await issuedInvoice(cycleId);
  const cn = (await (await call("POST", `/invoices/${id}/credit-note`)).json()).id;
  assert.ok((await call("POST", `/invoices/${id}/void`, { reason: "wrong client" })).ok);
  const res = await call("POST", `/invoices/${cn}/issue`);
  const payments = await db.payment.findMany({ where: { invoiceId: id } });
  assert.ok(res.status === 400 || payments.length === 0, `CN issued (${res.status}) and ${payments.length} OFFSET payment(s) landed on a VOID invoice`);
});

test("BUG: a full credit note leaves 0.01 owing (asymmetric half-cent rounding) and the invoice stays open", async () => {
  const cycleId = await newCycle();
  const id = await issuedInvoice(cycleId, [{ label: "Fee", qty: 1, unit: 2.3, taxRate: 5 }]);
  const cn = (await (await call("POST", `/invoices/${id}/credit-note`)).json()).id;
  assert.ok((await call("POST", `/invoices/${cn}/issue`)).ok);
  const r = await row(id);
  assert.equal(r.totals.balance, 0, `balance ${r.totals.balance} after crediting ${r.totals.total} in full`);
  assert.equal(r.status, "PAID");
});

test("BUG: issuing two invoices at once fails one with a 500 (count-based numbering)", async () => {
  const cycleId = await newCycle();
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const { id } = await (await call("POST", `/cycles/${cycleId}/invoices`)).json();
    await call("PUT", `/invoices/${id}`, { title: "T", lines: [{ label: "A", qty: 1, unit: 10, taxRate: 0 }] });
    ids.push(id);
  }
  const res = await Promise.all(ids.map((id) => call("POST", `/invoices/${id}/issue`)));
  assert.deepEqual(res.map((r) => r.status), ids.map(() => 201));
});

test("BUG: an unknown currency code is saved, then the PDF of the issued invoice 500s", async () => {
  const cycleId = await newCycle();
  const { id } = await (await call("POST", `/cycles/${cycleId}/invoices`)).json();
  const res = await call("PUT", `/invoices/${id}`, { title: "T", lines: [{ label: "A", qty: 1, unit: 1, taxRate: 0 }], currency: "DOLLARS" });
  assert.equal(res.status, 400, "a currency the PDF cannot print is refused when saved");
});

test.todo("Bengali names in the invoice PDF need an embedded Unicode font (Noto Sans Bengali)", async () => {
  const cycleId = await newCycle("মেঘনা টেক্সটাইল লিমিটেড");
  const id = await issuedInvoice(cycleId);
  const pdf = await call("GET", `/invoices/${id}/pdf`);
  assert.equal(pdf.status, 200);
  const raw = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  // Only the standard-14 Helvetica/Courier with WinAnsiEncoding: U+0995.. have no code there, so the
  // name is emitted as bytes like <aec798a8be> ("®Ç˜¨¾"). A Unicode name needs an embedded font.
  assert.match(raw, /FontFile2?/, `fonts: ${raw.match(/\/BaseFont\s*\/\S+/g)?.join(" ")}`);
});

// ------------------------------------------------------- frozen records, sites

test("BUG: staff can overwrite a submitted (frozen) form without reopening it", async () => {
  const cycleId = await newCycle();
  assert.equal((await call("POST", `/cycles/${cycleId}/transition`, { to: "APPLICATION" })).status, 204);
  await call("PUT", `/cycles/${cycleId}/forms/application`, { data: { legalName: "Original Ltd" } });
  assert.equal((await call("POST", `/cycles/${cycleId}/forms/application/submit`, {})).status, 204);
  const res = await call("PUT", `/cycles/${cycleId}/forms/application`, { data: { legalName: "Rewritten Ltd" } });
  const rec = await db.formRecord.findFirstOrThrow({ where: { cycleId, templateKey: "application" } });
  assert.equal(res.status, 400, "a submitted record is frozen until reopened");
  assert.equal(JSON.parse(rec.data).legalName, "Original Ltd", `submittedAt=${rec.submittedAt?.toISOString()} but data rewritten`);
});

test("BUG: the audit report of a completed audit can be reopened (only the plan is guarded)", async () => {
  const cycleId = await newCycle();
  assert.ok((await call("POST", `/cycles/${cycleId}/audits`, { type: "STAGE1" })).ok);
  const visit = await db.auditEvent.findFirstOrThrow({ where: { cycleId } });
  await call("PUT", `/cycles/${cycleId}/forms/audit-report`, { data: { summary: "ok" }, scope: visit.id });
  assert.equal((await call("POST", `/cycles/${cycleId}/forms/audit-report/submit`, { scope: visit.id })).status, 204);
  await db.auditEvent.update({ where: { id: visit.id }, data: { status: "COMPLETE" } });
  const res = await call("POST", `/cycles/${cycleId}/forms/audit-report/reopen`, { scope: visit.id });
  assert.equal(res.status, 400, "the report a completed audit (and the decision) rests on must stay frozen");
});

test("BUG: staff can add a site after the APR is approved (comment says sites lock at approval)", async () => {
  const cycleId = await newCycle();
  await call("PUT", `/cycles/${cycleId}/apr`, { input, feeInput: feeInput() });
  const apr = await db.apr.findFirstOrThrow({ where: { cycleId } });
  assert.ok((await call("POST", `/aprs/${apr.id}/approve`)).ok);
  const res = await call("POST", `/cycles/${cycleId}/sites`, { name: "Unaudited annex", kind: "SATELLITE", employees: 400 });
  assert.equal(res.status, 400, "the approved manday basis (and the certificate's site list) must not move");
});
