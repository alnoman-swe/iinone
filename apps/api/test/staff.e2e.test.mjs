import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { hashPassword } from "@iinone/core/auth";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { CyclesService } from "../dist/cycles/cycles.service.js";
import { setup } from "../dist/setup.js";

/** Competence (IAF code allocation, evidence, the review gate) and payouts (accrual, approval, payment). */
const schema = `test_staff_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app, db, base, admin, me, bodyId;
const ids = {};

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await call("POST", "/auth/signup", { bodyName: "Staff Cert", name: "Sam", email: "sam@staff.example", password: "password1" });
  admin = res.headers.getSetCookie()[0].split(";")[0];
  me = await (await call("GET", "/auth/me")).json();
  bodyId = (await db.user.findUniqueOrThrow({ where: { id: me.id } })).bodyId;
  for (const [key, roles] of [
    ["aud", ["AUDITOR"]],
    ["rev", ["TECHNICAL_REVIEWER"]],
  ]) {
    assert.equal((await call("POST", "/settings/people", { name: key, email: `${key}@staff.example`, roles, competences: ["ISO9001"] })).status, 201);
    ids[key] = (await db.user.findUniqueOrThrow({ where: { email: `${key}@staff.example` } })).id;
  }
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

const call = (method, path, body, cookie = admin) =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", cookie: cookie ?? "" }, body: body && JSON.stringify(body) });
const text = async (res) => `${res.status} ${await res.text()}`;

test("IAF codes are allocated with a basis, never twice, and withdrawn with a reason", async () => {
  const grant = (b) => call("POST", `/competence/${ids.aud}/allocations`, { scheme: "ISO9001", function: "AUDIT", iafCodes: [4, 17], ...b });
  assert.match(await text(await grant({ basis: "" })), /^400.*basis/);
  assert.equal((await grant({ basis: "Ten years in textiles" })).status, 201);
  assert.match(await text(await grant({ basis: "again" })), /already allocated/);

  const found = await (await call("GET", "/competence?scheme=ISO9001&code=4&fn=AUDIT")).json();
  assert.deepEqual(found.people.filter((p) => p.qualified).map((p) => p.name), ["aud"]);

  const a = await db.iafAllocation.findFirstOrThrow({ where: { userId: ids.aud, iafCode: 17 } });
  assert.match(await text(await call("POST", `/competence/allocations/${a.id}/withdraw`, { reason: "" })), /^400/);
  assert.equal((await call("POST", `/competence/allocations/${a.id}/withdraw`, { reason: "Left the sector" })).status, 201);
  const after = await (await call("GET", "/competence?scheme=ISO9001&code=17&fn=AUDIT")).json();
  assert.equal(after.people.some((p) => p.qualified), false, "a withdrawn code no longer qualifies");
});

test("evidence clears the file's flags; a witness needs someone else to witness it", async () => {
  const file = async () => (await call("GET", `/competence/${ids.aud}`)).json();
  assert.deepEqual((await file()).flags.map((f) => f.text).slice(0, 2), ["Induction not recorded", "Never witnessed"]);

  const rec = (b) => call("POST", `/competence/${ids.aud}/records`, b);
  assert.equal((await rec({ kind: "INDUCTION", date: "2026-01-05" })).status, 204);
  assert.match(await text(await rec({ kind: "WITNESS", date: "2026-03-01", outcome: "SATISFACTORY" })), /who witnessed/);
  assert.match(await text(await rec({ kind: "WITNESS", date: "2026-03-01", outcome: "SATISFACTORY", assessorId: ids.aud })), /themselves/);
  assert.equal((await rec({ kind: "WITNESS", date: "2026-03-01", outcome: "SATISFACTORY", assessorId: me.id })).status, 204);
  assert.match(await text(await rec({ kind: "EVALUATION", date: "2026-06-01", rating: 9 })), /1 to 5/);
  assert.equal((await rec({ kind: "EVALUATION", date: new Date().toISOString().slice(0, 10), rating: 4, assessorId: me.id })).status, 204);

  const f = await file();
  assert.deepEqual(f.flags, [], JSON.stringify(f.flags));
  assert.equal(f.standing, "OK");
});

test("the technical reviewer must hold the client's IAF codes, once the client has codes", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Coded Ltd", standards: ["ISO9001"] })).json();
  const cycle = await db.certificationCycle.findUniqueOrThrow({ where: { id } });
  const check = () => app.get(CyclesService).assertReviewCompetence(db.scoped(bodyId), { id: ids.rev }, id);
  await check(); // no codes on file: nothing to check

  assert.equal((await call("PATCH", `/clients/${cycle.organizationId}`, { name: "Coded Ltd", iafCodes: "4, 99" })).ok, true);
  assert.equal((await db.organization.findUniqueOrThrow({ where: { id: cycle.organizationId } })).iafCodes, "4", "unknown codes dropped");
  await assert.rejects(check, /not allocated IAF 4 for ISO 9001/);

  await call("POST", `/competence/${ids.rev}/allocations`, { scheme: "ISO9001", function: "AUDIT", iafCodes: [4], basis: "Auditing is not reviewing" });
  await assert.rejects(check, /IAF 4/);
  await call("POST", `/competence/${ids.rev}/allocations`, { scheme: "ISO9001", function: "REVIEW", iafCodes: [4], basis: "Former QMS lead" });
  await check();
});

test("pay rates never leak through other screens", async () => {
  const people = await (await call("GET", "/settings/people")).text();
  assert.doesNotMatch(people, /auditDayRate|commissionPercent/);
});

test("completed work accrues once; lines are approved by someone else, then paid with a reference", async () => {
  assert.equal((await call("PUT", `/payouts/${ids.aud}/rates`, { auditDayRate: 300 })).status, 204);
  assert.equal((await call("PUT", `/payouts/${me.id}/rates`, { auditDayRate: 200 })).status, 204);

  const { id: cycleId } = await (await call("POST", "/cycles", { name: "Paid Work Ltd", standards: ["ISO9001"] })).json();
  const visit = await db.auditEvent.create({
    data: {
      cycleId,
      type: "STAGE2",
      status: "COMPLETE",
      mandays: 4,
      actualEnd: new Date(),
      team: { create: [{ userId: ids.aud, role: "TEAM_LEADER" }, { userId: me.id, role: "AUDITOR" }, { userId: ids.rev, role: "OBSERVER" }] },
    },
  });

  const reg = await (await call("GET", "/payouts")).json();
  assert.equal(reg.raised, 2, "two paid team members; the observer earns nothing");
  assert.equal((await (await call("GET", "/payouts")).json()).raised, 0, "running again raises nothing");
  const line = await db.earning.findUniqueOrThrow({ where: { bodyId_sourceKey: { bodyId, sourceKey: `audit:${visit.id}:${ids.aud}` } } });
  assert.equal(line.qty * line.rate, 600);

  assert.match(await text(await call("POST", `/payouts/${me.id}/advance`, { from: "PENDING", to: "APPROVED" })), /^403.*another administrator/);
  assert.equal((await call("POST", `/payouts/${ids.aud}/advance`, { from: "PENDING", to: "APPROVED" })).status, 201);
  assert.match(await text(await call("POST", `/payouts/${ids.aud}/advance`, { from: "APPROVED", to: "PAID" })), /payment reference/);
  assert.equal((await call("POST", `/payouts/${ids.aud}/advance`, { from: "APPROVED", to: "PAID", reference: "TT-0042" })).status, 201);
  assert.match(await text(await call("POST", `/payouts/${ids.aud}/advance`, { from: "PAID", to: "VOID", reason: "oops" })), /^400/);
  assert.match(await text(await call("PUT", `/payouts/lines/${line.id}`, { qty: 1 })), /Only a pending line/);

  assert.equal((await call("POST", `/payouts/${ids.aud}/lines`, { kind: "EXPENSE", description: "Taxi", amount: -5 })).status, 400);
  assert.equal((await call("POST", `/payouts/${ids.aud}/lines`, { kind: "ADJUSTMENT", description: "Over-claimed day", amount: -50 })).status, 204);

  const st = await (await call("GET", `/payouts/${ids.aud}`)).json();
  assert.deepEqual(st.totals.paid, [{ currency: "USD", amount: 600 }]);
  assert.deepEqual(st.totals.pending, [{ currency: "USD", amount: -50 }]);
});

test("commission is raised on cash received for the cycle's owner", async () => {
  assert.equal((await call("PUT", `/payouts/${me.id}/rates`, { auditDayRate: 200, commissionPercent: 10 })).status, 204);
  const { id: cycleId } = await (await call("POST", "/cycles", { name: "Sold Ltd" })).json();
  await db.certificationCycle.update({ where: { id: cycleId }, data: { ownerId: me.id } });
  const invoice = await db.invoice.create({ data: { bodyId, cycleId, number: "STF-1", status: "ISSUED", currency: "BDT", lines: { create: [{ label: "Fee", unit: 1000 }] } } });
  const pay = await db.payment.create({ data: { invoiceId: invoice.id, amount: 1000, receivedAt: new Date() } });
  await call("GET", "/payouts");
  const c = await db.earning.findFirstOrThrow({ where: { sourceKey: `commission:${pay.id}` } });
  assert.equal(c.currency, "BDT");
  assert.equal(c.qty * c.rate, 100);

  // The payment removed: the unapproved commission goes with it.
  await db.payment.delete({ where: { id: pay.id } });
  await call("GET", "/payouts");
  assert.equal((await db.earning.findUniqueOrThrow({ where: { id: c.id } })).status, "VOID");
});

test("a non-administrator sees only their own statement", async () => {
  await db.user.update({ where: { id: ids.aud }, data: { passwordHash: await hashPassword("password1") } });
  const res = await call("POST", "/auth/login", { email: "aud@staff.example", password: "password1" });
  const aud = res.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await call("GET", `/payouts/${ids.aud}`, undefined, aud)).status, 200);
  assert.equal((await call("GET", `/payouts/${me.id}`, undefined, aud)).status, 403);
  assert.equal((await call("GET", "/payouts", undefined, aud)).status, 403);
  assert.equal((await call("POST", `/competence/${ids.aud}/records`, { kind: "INDUCTION", date: "2026-01-01" }, aud)).status, 403);
});
