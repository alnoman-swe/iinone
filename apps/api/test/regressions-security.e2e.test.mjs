import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { hashPassword } from "@iinone/core/auth";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";

/**
 * Security repros. Every test asserts the SAFE behaviour, so each failure is a bug.
 * Throwaway schema, real HTTP pipeline.
 */
const schema = `test_zzsec_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
process.env.SUPER_ADMIN_EMAIL = "ops@platform.example";
process.env.SUPER_ADMIN_PASSWORD = "operator-secret";
delete process.env.PAYMENT_PROVIDER;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app, db, base, founder, bodyId, slug;

const req = (method, path, body, cookie = "") =>
  fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(";")[0];
const F = (method, path, body) => req(method, path, body, founder);

let n = 0;
/** An organisation with one cycle, and a signed-in CLIENT user for it. */
async function client(name) {
  n += 1;
  const email = `c${n}@client${n}.example`;
  const { id: cycleId } = await (await F("POST", "/cycles", { name, contactEmail: email })).json();
  const { organizationId } = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
  await db.user.create({ data: { bodyId, name: `${name} user`, email, roles: "CLIENT", organizationId, passwordHash: await hashPassword("password1") } });
  const login = await req("POST", "/auth/login", { email, password: "password1" });
  assert.equal(login.status, 200);
  return { cycleId, organizationId, cookie: cookieOf(login) };
}

async function issuedInvoice(cycleId, unit = 1000) {
  return db.invoice.create({
    data: {
      bodyId, cycleId, number: `INV-${Math.random().toString(36).slice(2, 8)}`, status: "ISSUED",
      issueDate: new Date(), dueDate: new Date(Date.now() + 30 * 864e5),
      lines: { create: [{ label: "Stage 1", qty: 1, unit, taxRate: 0 }] },
    },
  });
}

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await req("POST", "/auth/signup", { bodyName: "Sec Cert", name: "Fay", email: "fay@sec.example", password: "password1" });
  founder = cookieOf(res);
  ({ bodyId } = await db.user.findUniqueOrThrow({ where: { email: "fay@sec.example" } }));
  ({ slug } = await db.certificationBody.findUniqueOrThrow({ where: { id: bodyId } }));
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

// ---------------------------------------------------------------- platform takeover

test("CRIT: anyone can sign up with an unclaimed SUPER_ADMIN_EMAIL address and become platform operator", async () => {
  const res = await req("POST", "/auth/signup", { bodyName: "Evil Co", name: "Mallory", email: "OPS@platform.example ", password: "password1" });
  assert.equal(res.status, 400, "an unclaimed operator address cannot be signed up for");
});

test("CRIT: a tenant ADMIN can rename themselves to an operator email and gain /platform (incl. impersonation)", async () => {
  const res = await req("POST", "/auth/signup", { bodyName: "Rogue Cert", name: "Rex", email: "rex@rogue.example", password: "password1" });
  const rex = cookieOf(res);
  const me = await (await req("GET", "/auth/me", undefined, rex)).json();
  const put = await req("PUT", `/settings/people/${me.id}`, { name: "Rex", email: "ops@platform.example", roles: me.roles }, rex);
  assert.equal(put.status, 400, "an admin cannot rename themselves to an operator address");
  const victim = await db.user.findUniqueOrThrow({ where: { email: "fay@sec.example" } });
  const imp = await req("POST", `/platform/users/${victim.id}/impersonate`, {}, rex);
  assert.equal(imp.status, 403, `impersonating another body's founder → ${imp.status}`);
});

// ---------------------------------------------------------------- money

test("HIGH: the default (manual) pay provider lets anyone holding the link mark the invoice paid; /webhooks/manual is unsigned", async () => {
  const c = await client("Payer Ltd");
  const inv = await issuedInvoice(c.cycleId);
  assert.equal((await F("POST", `/invoices/${inv.id}/intent`, {})).status, 201);
  // The client sees the intent row — including externalId — in the portal.
  const list = await (await req("GET", `/portal/cycles/${c.cycleId}/invoices`, undefined, c.cookie)).json();
  assert.equal(list.rows[0].intents[0].externalId, undefined, "the portal never sees the provider reference");
  const { externalId } = await db.paymentIntent.findFirstOrThrow({ where: { invoiceId: inv.id } });
  // The unsigned local adapter is for development; production refuses it.
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const hook = await fetch(`${base}/webhooks/manual`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ externalId, amount: 0.01 }) });
    assert.notEqual(hook.status, 200);
    assert.equal((await F("POST", `/invoices/${inv.id}/intent`, {})).status, 400, "no local pay link is minted in production");
  } finally {
    process.env.NODE_ENV = env;
  }
  assert.equal(await db.payment.count({ where: { invoiceId: inv.id } }), 0);
});

test("HIGH: a pay link still settles after the invoice was VOIDED", async () => {
  const c = await client("Voided Ltd");
  const inv = await issuedInvoice(c.cycleId);
  await F("POST", `/invoices/${inv.id}/intent`, {});
  const { token } = await db.paymentIntent.findFirstOrThrow({ where: { invoiceId: inv.id } });
  assert.equal((await F("POST", `/invoices/${inv.id}/void`, { reason: "wrong client" })).status, 201);
  const settle = await req("POST", `/pay/${slug}/${token}/settle`);
  const payments = await db.payment.count({ where: { invoiceId: inv.id } });
  assert.equal(payments, 0, `settle → ${settle.status}; payment recorded against a VOID invoice`);
});

test("HIGH: a pay link settles its full amount again after staff recorded the balance (double payment)", async () => {
  const c = await client("Twice Ltd");
  const inv = await issuedInvoice(c.cycleId, 500);
  await F("POST", `/invoices/${inv.id}/intent`, {});
  const { token } = await db.paymentIntent.findFirstOrThrow({ where: { invoiceId: inv.id } });
  assert.equal((await F("POST", `/invoices/${inv.id}/payments`, { amount: 500 })).status, 201);
  await req("POST", `/pay/${slug}/${token}/settle`);
  const { _sum } = await db.payment.aggregate({ where: { invoiceId: inv.id }, _sum: { amount: true } });
  assert.equal(_sum.amount, 500, `invoice of 500 now carries ${_sum.amount} in payments`);
});

// ---------------------------------------------------------------- portal

test("MED: the portal cycle view returns DRAFT proposals and staff-only form records to the client", async () => {
  const c = await client("Peek Ltd");
  const apr = await db.apr.create({ data: { cycleId: c.cycleId, version: 1, input: "{}", derivation: "{}", feeInput: "{}" } });
  await db.proposal.create({ data: { cycleId: c.cycleId, aprId: apr.id, version: 1, status: "DRAFT", total: 99999, notes: "internal: floor price 70k" } });
  await db.formRecord.create({ data: { cycleId: c.cycleId, templateKey: "technical-review", templateVersion: "1", data: JSON.stringify({ note: "reviewer doubts competence" }) } });
  const cycle = await (await req("GET", `/portal/cycles/${c.cycleId}`, undefined, c.cookie)).json();
  assert.deepEqual(cycle.proposals.filter((p) => p.status === "DRAFT"), [], "draft proposal leaked");
  assert.deepEqual(cycle.forms.filter((f) => f.templateKey !== "application"), [], "internal form leaked");
});

test("MED: a client can push a VERIFIED finding back to RESPONDED", async () => {
  const c = await client("Undo Ltd");
  const visit = await db.auditEvent.create({ data: { cycleId: c.cycleId, type: "STAGE2" } });
  const f = await db.finding.create({ data: { auditEventId: visit.id, reference: "S2-01", clause: "7.2", type: "MINOR", description: "x", status: "VERIFIED" } });
  const res = await req("POST", `/portal/findings/${f.id}/respond`, { correction: "changed my mind" }, c.cookie);
  const after = await db.finding.findUniqueOrThrow({ where: { id: f.id } });
  assert.equal(after.status, "VERIFIED", `respond → ${res.status}, status now ${after.status}`);
});

test("MED: a portal client can store a negative headcount on a site (staff path clamps to 0)", async () => {
  const c = await client("Neg Ltd");
  const res = await req("POST", "/portal/sites", { name: "Ghost site", employees: -5000 }, c.cookie);
  const site = await db.site.findFirst({ where: { organizationId: c.organizationId, name: "Ghost site" } });
  assert.ok(res.status === 400 || (site && site.employees >= 0), `stored employees=${site?.employees}`);
});

test("MED: staff can attach an appointment to org B with cycle A; client B then reads and cancels A's meeting", async () => {
  const a = await client("Alpha Ltd");
  const b = await client("Bravo Ltd");
  const res = await F("POST", "/appointments", { date: "2030-01-15", time: "10:00", organizationId: b.organizationId, cycleId: a.cycleId, notes: "Alpha pricing call" });
  const { id } = res.status === 201 ? await res.json() : {};
  const seen = id ? (await (await req("GET", `/portal/cycles/${b.cycleId}/appointments`, undefined, b.cookie)).json()).appointments.some((x) => x.id === id) : false;
  const cancel = id ? (await req("POST", `/appointments/${id}/client-cancel`, {}, b.cookie)).status : 0;
  assert.equal(res.status, 400, `mismatched org/cycle accepted → ${res.status}; client B sees it: ${seen}; client B cancel → ${cancel}`);
});

// ---------------------------------------------------------------- nested ids

test("MED: reopening the audit plan on cycle A with scope = cycle B's visit wipes B's client agreement", async () => {
  const { id: A } = await (await F("POST", "/cycles", { name: "Cycle A Ltd" })).json();
  const { id: B } = await (await F("POST", "/cycles", { name: "Cycle B Ltd" })).json();
  const visitB = await db.auditEvent.create({
    data: { cycleId: B, type: "STAGE2", planSentAt: new Date(), planAgreedAt: new Date(), planAgreedBy: "Client B", planAgreement: "Agreed in the client portal" },
  });
  const res = await F("POST", `/cycles/${A}/forms/audit-plan/reopen`, { scope: visitB.id });
  const after = await db.auditEvent.findUniqueOrThrow({ where: { id: visitB.id } });
  assert.ok(after.planAgreedAt, `reopen → ${res.status} yet B's agreement was wiped (planAgreedAt=${after.planAgreedAt})`);
});

// ---------------------------------------------------------------- input validation

test("LOW: impossible dates roll over silently (2026-02-30 → 2026-03-02) and garbage dates are 500s", async () => {
  const c = await client("Dates Ltd");
  const inv = await issuedInvoice(c.cycleId);
  const r1 = await F("POST", `/invoices/${inv.id}/payments`, { amount: 1, receivedAt: "2026-02-30" });
  const p = await db.payment.findFirst({ where: { invoiceId: inv.id } });
  const r2 = await F("POST", `/invoices/${inv.id}/payments`, { amount: 1, receivedAt: "not a date" });
  const r3 = await F("POST", "/cycles", { name: "Bad Date Ltd", nextActionAt: "not a date" });
  assert.deepEqual(
    [r1.status, r2.status, r3.status],
    [400, 400, 400],
    `2026-02-30 stored as ${p?.receivedAt?.toISOString()}; garbage → ${r2.status} / ${r3.status}`,
  );
});

test("LOW: an email signup accepts (and trims) can never be used to sign in — LoginDto @IsEmail runs before trim", async () => {
  const s1 = await req("POST", "/auth/signup", { bodyName: "Intranet Cert", name: "Ivy", email: "ivy@intranet", password: "password1" });
  assert.equal(s1.status, 201);
  const l1 = await req("POST", "/auth/login", { email: "ivy@intranet", password: "password1" });
  const l2 = await req("POST", "/auth/login", { email: " fay@sec.example ", password: "password1" });
  assert.deepEqual([l1.status, l2.status], [200, 200]);
});

test("LOW: no brute-force limit on /auth/login", async () => {
  const statuses = [];
  for (let i = 0; i < 30; i++) statuses.push((await req("POST", "/auth/login", { email: "fay@sec.example", password: `guess${i}xx` })).status);
  assert.ok(statuses.includes(429), `30 wrong passwords in a row: ${[...new Set(statuses)]}`);
});
