import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";
import { Sweeps } from "../dist/cycles/sweeps.js";

/**
 * Bug-hunt repros for the certification workflow (ISO 17021-1). Every test
 * asserts the COMPLIANT behaviour, so each failing test is a live bug.
 */
const schema = `test_zzwf_${process.pid}`;
const base0 = process.env.DATABASE_URL;
if (!/localhost|127\.0\.0\.1/.test(base0 ?? "")) throw new Error("Refusing to run against a non-local DATABASE_URL");
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
delete process.env.RESEND_API_KEY;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

const DAY = 86_400_000;
let app, db, base, bodyId;
const who = {};
const ids = {};

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);

  const res = await call("POST", "/auth/signup", { bodyName: "ZZ Workflow Cert", name: "Imran", email: "imran@zz.example", password: "password1" });
  who.imran = cookieOf(res);
  ({ bodyId, id: ids.imran } = await ok("GET", "/auth/me", undefined, "imran"));
  for (const [key, roles, competences] of [
    ["farhana", ["SCHEME_MANAGER", "APP_REVIEWER"], []],
    ["kamal", ["AUDITOR"], ["ISO9001"]],
    ["dina", ["AUDITOR", "DECISION_MAKER"], ["ISO9001"]],
    ["rashed", ["DECISION_MAKER"], []],
    ["tariq", ["TECHNICAL_REVIEWER"], []],
  ]) {
    await ok("POST", "/settings/people", { name: key[0].toUpperCase() + key.slice(1), email: `${key}@zz.example`, roles, competences }, "imran");
    await claim(key, `${key}@zz.example`);
  }
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

const call = (method, path, body, cookie = "") =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", cookie }, body: body && JSON.stringify(body) });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(";")[0];
async function ok(method, path, body, as) {
  const res = await call(method, path, body, who[as]);
  const text = await res.text();
  assert.ok(res.ok, `${as}: ${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
/** Status + body, no assertion: the repro decides what is expected. */
async function attempt(method, path, body, as) {
  const res = await call(method, path, body, who[as]);
  return { status: res.status, text: await res.text() };
}
async function claim(person, email) {
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: email, kind: "AUTH" }, orderBy: { createdAt: "desc" } });
  const res = await call("POST", "/auth/set-password", { token: mail.bodyHtml.match(/set-password\/([\w-]+)/)[1], password: "password1" });
  assert.equal(res.status, 200, `${person} set a password`);
  who[person] = cookieOf(res);
  ids[person] = (await ok("GET", "/auth/me", undefined, person)).id;
}

let n = 0;
/** A client with a portal login and one ISO 9001 cycle in `state`. */
async function client(state) {
  n += 1;
  const email = `c${n}@client${n}.example`;
  const { id } = await ok("POST", "/cycles", { name: `Client ${n} Ltd`, contactEmail: email, standards: ["ISO9001"] }, "imran");
  const cycle = await db.certificationCycle.update({ where: { id }, data: { state, schemes: JSON.stringify([{ scheme: "ISO9001" }]) } });
  await ok("POST", `/clients/${cycle.organizationId}/invite`, undefined, "imran");
  await claim(`c${n}`, email);
  return { cycle, as: `c${n}` };
}
async function certificate(cycleId, expiryDate, status = "ACTIVE") {
  return db.certificate.create({
    data: { bodyId, cycleId, number: `C-${cycleId}`, schemes: "ISO9001", scope: "Test", issueDate: new Date(expiryDate.getTime() - 1095 * DAY), expiryDate, status },
  });
}
async function visit(cycleId, type, extra = {}) {
  const v = await db.auditEvent.create({ data: { cycleId, type, status: "COMPLETE", actualEnd: new Date(Date.now() - 2 * DAY), planSentAt: new Date(), planAgreedAt: new Date(), ...extra } });
  await db.auditTeamMember.create({ data: { auditEventId: v.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  return v;
}
const isRefused = (r) => r.status >= 400 && r.status < 500;

// ---------------------------------------------------------------- §5.2 conflicts

test("BUG: a decision maker with a declared consultancy conflict can grant, suspend and withdraw (§5.2.2, §9.5)", async () => {
  const { cycle } = await client("DECISION");
  await visit(cycle.id, "STAGE2");
  await db.review.create({ data: { cycleId: cycle.id, type: "TECHNICAL", outcome: "APPROVED", reviewerId: ids.tariq } });
  await ok("POST", `/cycles/${cycle.id}/reviews`, { type: "DECISION", outcome: "APPROVED" }, "dina");
  await ok("POST", `/settings/people/${ids.rashed}/declarations`, { organizationId: cycle.organizationId, reason: "CONSULTANCY", detail: "Wrote their QMS manual last year" }, "imran");

  // The conflict is known to the system: rashed may not even record a review.
  const review = await attempt("POST", `/cycles/${cycle.id}/reviews`, { type: "DECISION", outcome: "APPROVED" }, "rashed");
  assert.ok(isRefused(review) && /Impartiality/.test(review.text), "sanity: conflict blocks recording a review");

  const grant = await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed");
  const suspend = isRefused(grant) ? null : await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "rashed");
  assert.ok(isRefused(grant), `conflicted DM granted certification (HTTP ${grant.status})${suspend ? `; and suspended it too (HTTP ${suspend.status})` : ""}`);
});

// ---------------------------------------------------------------- §9.7 appeals

test("BUG: the decision maker who suspended a certificate can handle and decide the appeal against it (§9.7.2, §9.7.7)", async () => {
  const { cycle, as } = await client("CERTIFIED");
  await certificate(cycle.id, new Date(Date.now() + 400 * DAY));
  await ok("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "rashed");
  const { id } = await ok("POST", `/portal/cycles/${cycle.id}/cases`, { kind: "APPEAL", subject: "Suspension", description: "We dispute the suspension." }, as);

  const handle = await attempt("POST", `/cases/${id}/validate`, { valid: true, handlerId: ids.rashed }, "farhana");
  let decide = null;
  if (!isRefused(handle)) decide = await attempt("POST", `/cases/${id}/decide`, { outcome: "NOT_UPHELD", decision: "Suspension stands." }, "rashed");
  assert.ok(isRefused(handle), `the person who suspended was accepted as appeal handler (HTTP ${handle.status})${decide ? `, and decided their own appeal (HTTP ${decide.status})` : ""}`);
});

// ---------------------------------------------------------------- §9.5 / §9.6.3

test("BUG: a recertification decision recorded before the audit was even reported complete is accepted (§9.5.1, §9.6.3.2)", async () => {
  const { cycle } = await client("RECERTIFICATION");
  await certificate(cycle.id, new Date(Date.now() + 90 * DAY));
  // Audit days were yesterday; the report is not in and the visit not complete.
  const yesterday = new Date(Date.now() - DAY).toISOString().slice(0, 10);
  const v = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "RECERTIFICATION", planSentAt: new Date(), planAgreedAt: new Date() } });
  await db.auditTeamMember.create({ data: { auditEventId: v.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  await ok("POST", `/audits/${v.id}/days`, { date: yesterday, days: 1 }, "farhana");

  // The decision maker "decides" now, before there is any report to decide on.
  await ok("POST", `/cycles/${cycle.id}/reviews`, { type: "DECISION", outcome: "APPROVED", comments: "pre-decided" }, "rashed");

  // Afterwards the audit is reported complete and its report submitted.
  await ok("POST", `/audits/${v.id}/complete`, {}, "kamal");
  await db.formRecord.create({ data: { cycleId: cycle.id, templateKey: "audit-report", scope: v.id, templateVersion: "1", submittedAt: new Date() } });

  const grant = await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed");
  assert.ok(isRefused(grant), `granted on a decision recorded before the audit report existed (HTTP ${grant.status})`);
});

// ---------------------------------------------------------------- §9.5.2 c

test("BUG: an empty client 'response' to a minor clears the correction-plan gate on the decision (§9.5.2 c / §9.5.3)", async () => {
  const { cycle, as } = await client("DECISION");
  const v = await visit(cycle.id, "STAGE2");
  const f = await db.finding.create({ data: { auditEventId: v.id, reference: "S2-01", clause: "7.5", type: "MINOR", description: "Doc control" } });
  await db.review.create({ data: { cycleId: cycle.id, type: "TECHNICAL", outcome: "APPROVED", reviewerId: ids.tariq } });
  await ok("POST", `/cycles/${cycle.id}/reviews`, { type: "DECISION", outcome: "APPROVED" }, "rashed");

  const before = await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed");
  assert.ok(isRefused(before) && /correction plan/.test(before.text), "sanity: open minor blocks");

  // Now refused outright; a real answer still does not clear the gate until we verify it.
  assert.ok(isRefused(await attempt("POST", `/portal/findings/${f.id}/respond`, { correction: "", rootCause: "", correctiveAction: "" }, as)));
  await ok("POST", `/portal/findings/${f.id}/respond`, { correction: "Fixed", rootCause: "Training", correctiveAction: "Retrain" }, as);
  const after = await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed");
  assert.ok(isRefused(after), `certified with a minor whose 'plan' is three empty strings, never reviewed or accepted by the CB (HTTP ${after.status})`);
});

// ---------------------------------------------------------------- §9.3 order

test("BUG: a Stage 2 audit can be reported complete before Stage 1 is complete (§9.3.1)", async () => {
  const { cycle } = await client("STAGE1");
  const s1 = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE1" } });
  await db.auditTeamMember.create({ data: { auditEventId: s1.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  await ok("POST", `/cycles/${cycle.id}/audits`, { type: "STAGE2" }, "farhana");
  const s2 = await db.auditEvent.findFirstOrThrow({ where: { cycleId: cycle.id, type: "STAGE2" } });
  await ok("POST", `/audits/${s2.id}/team`, { userId: ids.kamal, role: "TEAM_LEADER" }, "farhana");
  await db.auditEvent.update({ where: { id: s2.id }, data: { planSentAt: new Date(), planAgreedAt: new Date() } });
  const r = await attempt("POST", `/audits/${s2.id}/complete`, { actualStart: "2026-01-10", actualEnd: "2026-01-11" }, "kamal");
  assert.ok(isRefused(r), `Stage 2 reported complete while the cycle is still at Stage 1 with Stage 1 open (HTTP ${r.status})`);
});

// ---------------------------------------------------------------- §9.6.5

test("BUG: a suspended certificate is never withdrawn and can be lifted after 8 months (§9.6.5.3; 6-month policy)", async () => {
  const { cycle } = await client("CERTIFIED");
  await certificate(cycle.id, new Date(Date.now() + 700 * DAY));
  await ok("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "rashed");
  await db.auditLog.updateMany({ where: { cycleId: cycle.id, toState: "SUSPENDED" }, data: { at: new Date(Date.now() - 240 * DAY) } });
  await app.get(Sweeps).run();
  const swept = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycle.id } });
  const lift = swept.state === "SUSPENDED" ? await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "dina") : null;
  assert.ok(swept.state === "WITHDRAWN" || (lift && isRefused(lift)), `8-month suspension: state ${swept.state}, lift HTTP ${lift?.status}`);
});

test("BUG: suspending then lifting an EXPIRED certificate (beyond the restore window) marks it ACTIVE again", async () => {
  const { cycle } = await client("CERTIFIED");
  await certificate(cycle.id, new Date(Date.now() - 240 * DAY), "EXPIRED");
  await ok("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "rashed");
  const mid = await db.certificate.findUniqueOrThrow({ where: { cycleId: cycle.id } });
  const lift = await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "dina");
  const cert = await db.certificate.findUniqueOrThrow({ where: { cycleId: cycle.id } });
  assert.notEqual(cert.status, "ACTIVE", `expired 8 months ago; after suspend (status ${mid.status}) + lift (HTTP ${lift.status}) the register says ${cert.status}`);
});

// ---------------------------------------------------------------- §7.1 / IAF MD 2

test("BUG: audit team sector (IAF code) competence is never enforced — only shown in the UI (§7.1.2, §9.2.2, IAF MD 2)", async () => {
  const { cycle } = await client("CONTRACTED");
  await db.organization.update({ where: { id: cycle.organizationId }, data: { iafCodes: "3" } });
  const s1 = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE1" } });
  // kamal holds no IAF allocation at all, for any code or function.
  assert.equal(await db.iafAllocation.count({ where: { userId: ids.kamal } }), 0);
  const assign = await attempt("POST", `/audits/${s1.id}/team`, { userId: ids.kamal, role: "TEAM_LEADER" }, "farhana");
  const start = isRefused(assign) ? null : await attempt("POST", `/cycles/${cycle.id}/transition`, { to: "STAGE1" }, "farhana");
  const complete = start && !isRefused(start) ? await attempt("POST", `/audits/${s1.id}/complete`, {}, "kamal") : null;
  assert.ok(isRefused(assign) || isRefused(start) || isRefused(complete),
    `team without IAF 3 allocation: assign ${assign.status}, start ${start?.status}, complete ${complete?.status}`);
});

// ---------------------------------------------------------------- input edges

test("BUG: completing an audit with an unparseable actualEnd is a 500, not a 400", async () => {
  const { cycle } = await client("STAGE1");
  const s1 = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE1" } });
  await db.auditTeamMember.create({ data: { auditEventId: s1.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  const r = await attempt("POST", `/audits/${s1.id}/complete`, { actualEnd: "next tuesday" }, "kamal");
  assert.ok(isRefused(r), `HTTP ${r.status} ${r.text.slice(0, 120)}`);
});

test("BUG: an APR whose Stage 2 is overridden to 0 (or negative) days is approvable", async () => {
  const { cycle } = await client("APR");
  const input = {
    schemes: [{ scheme: "ISO9001" }], sites: [], shifts: { count: 1, identical: true }, adjustments: [], integrated: false,
    overrides: [{ target: "STAGE2", value: -2, by: "Farhana", justification: "client asked" }],
  };
  await ok("PUT", `/cycles/${cycle.id}/apr`, { input, feeInput: {} }, "farhana");
  const apr = await db.apr.findFirstOrThrow({ where: { cycleId: cycle.id } });
  const stages = JSON.parse(apr.derivation).stages;
  const r = await attempt("POST", `/aprs/${apr.id}/approve`, undefined, "farhana");
  assert.ok(isRefused(r) || stages.STAGE2 > 0, `Stage 2 = ${stages.STAGE2} days, approve HTTP ${r.status}`);
});

test("BUG: a Stage 2 can be reported with an actualEnd a year in the future, moving the §9.5.3.2 six-month window", async () => {
  const { cycle } = await client("STAGE2");
  const s2 = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE2", planSentAt: new Date(), planAgreedAt: new Date() } });
  await db.auditTeamMember.create({ data: { auditEventId: s2.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  const future = new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10);
  const r = await attempt("POST", `/audits/${s2.id}/complete`, { actualStart: "2026-01-10", actualEnd: future }, "kamal");
  assert.ok(isRefused(r), `actualEnd ${future} accepted (HTTP ${r.status})`);
});
