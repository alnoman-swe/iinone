import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";
import { Sweeps } from "../dist/cycles/sweeps.js";

/** The cycle engine's own rules: races, impartiality of the record, expiry, renewal. */
const schema = `test_engine_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

const DAY = 86_400_000;
let app, db, base, cookie, me;

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await call("POST", "/auth/signup", { bodyName: "Engine Cert", name: "Eve", email: "eve@engine.example", password: "password1" });
  cookie = res.headers.getSetCookie()[0].split(";")[0];
  me = await (await call("GET", "/auth/me")).json();
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

const call = (method, path, body) =>
  fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", cookie: cookie ?? "" },
    body: body && JSON.stringify(body),
  });

/** A certified cycle with a certificate, built straight in the database. */
async function certified(name, { issued, expires }) {
  const { id } = await (await call("POST", "/cycles", { name })).json();
  const { bodyId } = await db.certificationCycle.findUniqueOrThrow({ where: { id } });
  await db.certificationCycle.update({ where: { id }, data: { state: "CERTIFIED", decisionDate: issued, expiryDate: expires } });
  await db.certificate.create({
    data: { bodyId, cycleId: id, number: `ENG/${name}`, schemes: "ISO9001", scope: "Widgets", issueDate: issued, expiryDate: expires },
  });
  return id;
}

test("two simultaneous moves: one wins, the other is told to refresh", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Race Ltd" })).json();
  const [a, b] = await Promise.all([
    call("POST", `/cycles/${id}/transition`, { to: "APPLICATION" }),
    call("POST", `/cycles/${id}/transition`, { to: "APPLICATION" }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [204, 400]);
  assert.equal(await db.auditLog.count({ where: { cycleId: id, toState: "APPLICATION" } }), 1);
});

test("an auditor cannot record the technical review, nor leave the team once it is reported", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Own Work Ltd" })).json();
  const visit = await db.auditEvent.create({ data: { cycleId: id, type: "STAGE2" } });
  const member = await db.auditTeamMember.create({ data: { auditEventId: visit.id, userId: me.id, role: "TEAM_LEADER" } });

  // A review belongs to its stage: not before the audit it reviews.
  const early = await call("POST", `/cycles/${id}/reviews`, { type: "TECHNICAL" });
  assert.match((await early.json()).message, /recorded at "Technical review"/);
  await db.certificationCycle.update({ where: { id }, data: { state: "TECHNICAL_REVIEW" } });
  const review = await call("POST", `/cycles/${id}/reviews`, { type: "TECHNICAL" });
  assert.equal(review.status, 400);
  assert.match((await review.json()).message, /member of the audit team/);
  assert.equal((await call("POST", `/cycles/${id}/reviews`, { type: "NOT_A_TYPE" })).status, 400);

  // §9.2.3: a Stage 2 is reported only on a plan the client agreed.
  const unplanned = await call("POST", `/audits/${visit.id}/complete`, {});
  assert.equal(unplanned.status, 400);
  assert.match((await unplanned.json()).message, /audit plan/);
  await db.auditEvent.update({ where: { id: visit.id }, data: { planSentAt: new Date() } });
  assert.equal((await call("POST", `/audits/${visit.id}/plan-agreement`, { how: "By email from the MD" })).status, 201);

  assert.equal((await call("POST", `/audits/${visit.id}/complete`, {})).status, 201);
  assert.equal((await call("POST", `/audits/${visit.id}/complete`, {})).status, 400, "reported once");
  const drop = await call("DELETE", `/team-members/${member.id}`);
  assert.equal(drop.status, 400);
  assert.match((await drop.json()).message, /part of the record/);
});

test("a visit cannot be reported complete without a team leader", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Leaderless Ltd" })).json();
  const visit = await db.auditEvent.create({ data: { cycleId: id, type: "STAGE1" } });
  const res = await call("POST", `/audits/${visit.id}/complete`, {});
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /team leader/);
});

test("a major closes only on a full response, and a status update keeps the client's answer", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Major Ltd" })).json();
  const visit = await db.auditEvent.create({ data: { cycleId: id, type: "STAGE2" } });
  const f = await db.finding.create({ data: { auditEventId: visit.id, reference: "S2-01", clause: "8.5", description: "No control", type: "MAJOR", correction: "Fixed it" } });

  const close = await call("POST", `/findings/${f.id}`, { status: "CLOSED" });
  assert.equal(close.status, 400);
  assert.match((await close.json()).message, /root cause, corrective action/);
  assert.equal((await call("POST", `/findings/${f.id}`, { status: "WHATEVER" })).status, 400);

  assert.equal((await call("POST", `/findings/${f.id}`, { status: "VERIFIED" })).status, 201);
  assert.equal((await db.finding.findUniqueOrThrow({ where: { id: f.id } })).correction, "Fixed it");
  assert.equal((await call("POST", `/findings/${f.id}`, { status: "CLOSED", rootCause: "No check", correctiveAction: "Added a check" })).status, 201);
});

test("the sweep expires lapsed certificates once, and an expired one cannot be un-suspended", async () => {
  const id = await certified("Lapsed", { issued: new Date(Date.now() - 1100 * DAY), expires: new Date(Date.now() - DAY) });
  const live = await certified("Live", { issued: new Date(), expires: new Date(Date.now() + 1000 * DAY) });
  await db.certificationCycle.update({ where: { id }, data: { state: "SUSPENDED" } });
  await db.certificate.update({ where: { cycleId: id }, data: { status: "SUSPENDED" } });

  const sweeps = app.get(Sweeps);
  await sweeps.run();
  await sweeps.run();
  assert.equal((await db.certificate.findUniqueOrThrow({ where: { cycleId: id } })).status, "EXPIRED");
  assert.equal((await db.certificate.findUniqueOrThrow({ where: { cycleId: live } })).status, "ACTIVE");
  assert.equal(await db.auditLog.count({ where: { cycleId: id, action: { endsWith: "expired" } } }), 1);

  const lift = await call("POST", `/cycles/${id}/transition`, { to: "CERTIFIED" });
  assert.equal(lift.status, 400);
  assert.match((await lift.json()).message, /expired while suspended/);
});

test("recertification granted early carries the old expiry on by three years", async () => {
  const expires = new Date(Date.now() + 60 * DAY);
  const id = await certified("Renewed", { issued: new Date(Date.now() - 1035 * DAY), expires });
  await db.certificationCycle.update({ where: { id }, data: { state: "RECERTIFICATION" } });
  const visit = await db.auditEvent.create({
    data: { cycleId: id, type: "RECERTIFICATION", status: "COMPLETE", actualEnd: new Date(Date.now() - 5 * DAY) },
  });
  await db.formRecord.create({ data: { cycleId: id, templateKey: "audit-report", templateVersion: "1", scope: visit.id, title: "Report", data: "{}", submittedAt: new Date() } });

  // The decision from three years ago does not count; one recorded now does.
  const stale = await call("POST", `/cycles/${id}/transition`, { to: "CERTIFIED" });
  assert.match((await stale.json()).message, /recertification decision/);
  assert.equal((await call("POST", `/cycles/${id}/reviews`, { type: "DECISION" })).status, 204);
  assert.equal((await call("POST", `/cycles/${id}/transition`, { to: "CERTIFIED" })).status, 204);

  const cert = await db.certificate.findUniqueOrThrow({ where: { cycleId: id } });
  const want = new Date(expires);
  want.setMonth(want.getMonth() + 36);
  assert.equal(cert.expiryDate.toISOString().slice(0, 10), want.toISOString().slice(0, 10));
  assert.equal(cert.version, 2);
});

test("each record action is refused to a role the workflow does not give it", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Roles Ltd" })).json();
  const visit = await db.auditEvent.create({ data: { cycleId: id, type: "STAGE1" } });
  const apr = await db.apr.create({ data: { cycleId: id, version: 1, input: "{}", derivation: '{"initial":1}', feeInput: "{}" } });
  const as = (roles) => db.user.update({ where: { id: me.id }, data: { roles } });
  const refused = async (roles, method, path, body) => {
    await as(roles);
    const res = await call(method, path, body);
    assert.equal(res.status, 403, `${roles} ${method} ${path}`);
    assert.match((await res.json()).message, /requires the/);
  };
  try {
    await refused("SALES", "POST", `/cycles/${id}/audits`, { type: "STAGE1" });
    await refused("AUDITOR", "POST", `/audits/${visit.id}/team`, { userId: me.id, role: "AUDITOR" });
    await refused("AUDITOR", "POST", `/cycles/${id}/proposals`);
    await refused("AUDITOR", "PUT", `/cycles/${id}/apr`, { input: {}, feeInput: {} });
    await refused("APP_REVIEWER", "POST", `/aprs/${apr.id}/approve`);
    await refused("SALES", "POST", `/cycles/${id}/risks`, { description: "x" });
    await refused("SALES", "POST", `/audits/${visit.id}/findings`, { type: "MINOR" });
    await refused("TECHNICAL_REVIEWER", "POST", `/audits/${visit.id}/days`, { date: "2026-12-01" });
    // and the role it does belong to gets through
    await as("SCHEME_MANAGER");
    assert.equal((await call("POST", `/cycles/${id}/audits`, { type: "STAGE1" })).status, 204);
  } finally {
    await as(me.roles.join(","));
  }
});
