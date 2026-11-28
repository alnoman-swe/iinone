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
 * ISO 17021-1 clause 9, the parts most often found missing at assessment:
 * the audit plan agreed with the client (§9.2.3), appeals and complaints
 * handled independently and closed formally (§9.7, §9.8), every decision on a
 * certificate kept from those who audited it (§9.5.1.1), and recertification
 * after a lapse (§9.6.3.2.4–5). Each test acts as the person who does it.
 */
const schema = `test_c9_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
delete process.env.RESEND_API_KEY;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

const DAY = 86_400_000;
let app, db, base, slug, bodyId;
const who = {};
const ids = {};

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);

  const res = await call("POST", "/auth/signup", { bodyName: "Clause Nine Cert", name: "Imran", email: "imran@c9.example", password: "password1" });
  who.imran = cookieOf(res);
  ({ bodyId, id: ids.imran } = await ok("GET", "/auth/me", undefined, "imran"));
  ({ slug } = await db.certificationBody.findUniqueOrThrow({ where: { id: bodyId } }));
  for (const [key, roles, competences] of [
    ["farhana", ["SCHEME_MANAGER", "APP_REVIEWER"], []],
    ["kamal", ["AUDITOR"], ["ISO9001"]],
    ["dina", ["AUDITOR", "DECISION_MAKER"], ["ISO9001"]],
    ["rashed", ["DECISION_MAKER"], []],
  ]) {
    await ok("POST", "/settings/people", { name: key[0].toUpperCase() + key.slice(1), email: `${key}@c9.example`, roles, competences }, "imran");
    await claim(key, `${key}@c9.example`);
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
async function refused(method, path, body, as, why) {
  const res = await call(method, path, body, who[as]);
  const text = await res.text();
  assert.ok(res.status >= 400 && res.status < 500, `${as}: ${method} ${path} should be refused, got ${res.status} ${text}`);
  if (why) assert.match(text, why);
}
async function claim(person, email) {
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: email, kind: "AUTH" }, orderBy: { createdAt: "desc" } });
  const res = await call("POST", "/auth/set-password", { token: mail.bodyHtml.match(/set-password\/([\w-]+)/)[1], password: "password1" });
  assert.equal(res.status, 200, `${person} set a password`);
  who[person] = cookieOf(res);
  ids[person] = (await ok("GET", "/auth/me", undefined, person)).id;
}

/** A client with a portal login and one ISO 9001 cycle, in whatever state the test needs. */
async function client(name, email, state = "CONTRACTED") {
  const { id } = await ok("POST", "/cycles", { name, contactEmail: email, standards: ["ISO9001"] }, "imran");
  const cycle = await db.certificationCycle.update({ where: { id }, data: { state, schemes: JSON.stringify([{ scheme: "ISO9001" }]) } });
  await ok("POST", `/clients/${cycle.organizationId}/invite`, undefined, "imran");
  const person = email.split("@")[0];
  await claim(person, email);
  return cycle;
}

// --------------------------------------------------------------- §9.2.3

test("the audit plan is sent, objected to, changed, agreed — and only then can the audit be reported", async () => {
  const cycle = await client("Plan Co", "pia@plan.example", "SURVEILLANCE");
  await ok("POST", `/cycles/${cycle.id}/audits`, { type: "SURVEILLANCE" }, "farhana");
  const visit = await db.auditEvent.findFirstOrThrow({ where: { cycleId: cycle.id } });
  await ok("POST", `/audits/${visit.id}/team`, { userId: ids.dina, role: "TEAM_LEADER" }, "farhana");
  await ok("POST", `/audits/${visit.id}/days`, { date: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10), days: 1 }, "farhana");

  await refused("POST", `/audits/${visit.id}/complete`, {}, "dina", /Submit the audit plan/);

  await ok("PUT", `/cycles/${cycle.id}/forms/audit-plan`, { scope: visit.id, data: { objectives: "a) conformity" } }, "dina");
  await ok("POST", `/cycles/${cycle.id}/forms/audit-plan/submit`, { scope: visit.id }, "dina");
  const sent = await db.emailMessage.findFirstOrThrow({ where: { to: "pia@plan.example", kind: "AUDIT_PLAN" } });
  assert.match(sent.bodyHtml, /Dina — Team leader/);
  assert.match(sent.bodyHtml, /object to any member/);

  // The client was told who is coming; the team cannot change behind their back.
  await refused("POST", `/audits/${visit.id}/team`, { userId: ids.kamal, role: "AUDITOR" }, "farhana", /Reopen the plan/);

  await refused("POST", `/portal/audits/${visit.id}/plan`, { answer: "OBJECT" }, "pia", /what you object to/);
  await ok("POST", `/portal/audits/${visit.id}/plan`, { answer: "OBJECT", note: "Dina audited our competitor last month." }, "pia");
  await refused("POST", `/audits/${visit.id}/complete`, {}, "dina", /not agreed/);
  assert.equal((await db.auditEvent.findUniqueOrThrow({ where: { id: visit.id } })).planObjection, "Dina audited our competitor last month.");

  // Valid objection: the team is reconstituted and the plan sent again.
  await ok("POST", `/cycles/${cycle.id}/forms/audit-plan/reopen`, { scope: visit.id }, "farhana");
  const member = await db.auditTeamMember.findFirstOrThrow({ where: { auditEventId: visit.id } });
  await ok("DELETE", `/team-members/${member.id}`, undefined, "farhana");
  await ok("POST", `/audits/${visit.id}/team`, { userId: ids.kamal, role: "TEAM_LEADER" }, "farhana");
  await ok("POST", `/cycles/${cycle.id}/forms/audit-plan/submit`, { scope: visit.id }, "kamal");
  await ok("POST", `/portal/audits/${visit.id}/plan`, { answer: "AGREE" }, "pia");

  const agreed = await db.auditEvent.findUniqueOrThrow({ where: { id: visit.id } });
  assert.ok(agreed.planAgreedAt);
  assert.equal(agreed.planAgreement, "Agreed in the client portal");
  assert.ok(agreed.planAgreedBy, "the agreeing account is named");
  // The logged day is ahead; the audit is reported as held today (a future end is refused).
  const today = new Date().toISOString().slice(0, 10);
  await ok("POST", `/audits/${visit.id}/complete`, { actualStart: today, actualEnd: today }, "kamal");
  await refused("POST", `/cycles/${cycle.id}/forms/audit-plan/reopen`, { scope: visit.id }, "farhana", /part of the (record|file)/);
});

// --------------------------------------------------------------- §9.7

test("an appeal: acknowledged, handled and decided by people not involved, closed with a formal notice", async () => {
  const cycle = await client("Appeal Ltd", "abe@appeal.example", "DECISION");
  const visit = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE2", status: "COMPLETE", actualEnd: new Date() } });
  await db.auditTeamMember.create({ data: { auditEventId: visit.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  await db.review.create({ data: { cycleId: cycle.id, type: "TECHNICAL", outcome: "APPROVED", reviewerId: ids.farhana } });

  const { reference, id } = await ok("POST", `/portal/cycles/${cycle.id}/cases`, {
    kind: "APPEAL", subject: "Major S2-01", description: "The freezer records were kept on paper and shown to the auditor.",
  }, "abe");
  assert.match(reference, /^APL-\d{4}-001$/);
  const ack = await db.emailMessage.findFirstOrThrow({ where: { to: "abe@appeal.example", kind: "CASE" } });
  assert.match(ack.subject, new RegExp(`${reference}: we have received your appeal`));

  // No decision is taken over the head of an open appeal.
  await refused("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed", /appeal on this certification is still open/);

  await refused("POST", `/cases/${id}/validate`, { valid: true, handlerId: ids.kamal }, "farhana", /cannot handle/);
  await refused("POST", `/cases/${id}/validate`, { valid: true, handlerId: ids.farhana }, "farhana", /cannot handle/, "the technical reviewer is involved too");
  await refused("POST", `/cases/${id}/validate`, { valid: true, handlerId: ids.rashed }, "kamal", /SCHEME_MANAGER or ADMIN/);
  await ok("POST", `/cases/${id}/validate`, { valid: true, handlerId: ids.rashed }, "farhana");

  await ok("POST", `/cases/${id}/update`, { message: "We are reviewing the paper records with the team leader.", notify: true }, "rashed");
  assert.ok(await db.emailMessage.findFirst({ where: { to: "abe@appeal.example", subject: { contains: "progress" } } }));

  await refused("POST", `/cases/${id}/decide`, { outcome: "UPHELD", decision: "" }, "imran", /decision and its reasons/);
  await ok("POST", `/cases/${id}/decide`, { outcome: "UPHELD", decision: "The paper records meet clause 8.5.1. S2-01 is withdrawn." }, "imran");
  await refused("POST", `/cases/${id}/close`, {}, "imran", /corrective action/);
  await ok("POST", `/cases/${id}/close`, { correctiveAction: "Auditors briefed: paper records are valid evidence." }, "imran");

  const closed = await db.case.findUniqueOrThrow({ where: { id } });
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.decidedById, ids.imran);
  assert.ok(await db.emailMessage.findFirst({ where: { to: "abe@appeal.example", subject: `${reference}: closed` } }), "formal notice of the end");
  const history = (await db.auditLog.findMany({ where: { caseId: id }, orderBy: { at: "asc" } })).map((l) => l.action);
  assert.ok(history.length >= 5, history.join(" | "));

  // The client reads the outcome, never the internal notes.
  const [mine] = await ok("GET", `/portal/cycles/${cycle.id}/cases`, undefined, "abe");
  assert.equal(mine.outcome, "UPHELD");
  assert.equal(mine.investigation, undefined);

  const after = await call("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, who.rashed);
  assert.doesNotMatch(await after.text(), /appeal/, "a closed appeal no longer holds the decision");
});

// --------------------------------------------------------------- §9.8

test("a public complaint about a certified client is referred to that client and closed with the publication choice", async () => {
  const cycle = await client("Complained Of Ltd", "cara@complained.example", "CERTIFIED");
  await refused("POST", `/public/${slug}/cases`, { kind: "COMPLAINT", subject: "x", description: "y", raisedByName: "Bo" }, "", /email address is required/);
  const { reference } = await ok("POST", `/public/${slug}/cases`, {
    kind: "COMPLAINT", subject: "Certificate used for an uncertified site", raisedByName: "Bo Buyer", raisedByEmail: "bo@buyer.example",
    description: "Their website shows the ISO 9001 logo on the Chattogram warehouse page.", organizationName: "Complained Of Ltd",
  }, "");
  assert.match(reference, /^CMP-\d{4}-001$/);
  const row = await db.case.findFirstOrThrow({ where: { reference } });
  assert.equal(row.channel, "PUBLIC");
  assert.match(row.description, /Organisation concerned: Complained Of Ltd/);

  await refused("POST", `/cases/${row.id}/validate`, { valid: true, handlerId: ids.farhana, aboutClient: true }, "farhana", /Link the certified client/);
  await ok("POST", `/cases/${row.id}/link`, { cycleId: cycle.id }, "farhana");
  await ok("POST", `/cases/${row.id}/validate`, { valid: true, handlerId: ids.farhana, aboutClient: true }, "farhana");
  await ok("POST", `/cases/${row.id}/decide`, { outcome: "PARTLY_UPHELD", decision: "The logo was misused on one page.", correctiveAction: "Client removed the logo; checked at next surveillance." }, "rashed");

  await refused("POST", `/cases/${row.id}/close`, {}, "farhana", /Refer this complaint/);
  await ok("POST", `/cases/${row.id}/refer`, {}, "farhana");
  const referral = await db.emailMessage.findFirstOrThrow({ where: { to: "cara@complained.example", kind: "CASE" } });
  assert.match(referral.bodyHtml, /9\.8\.4/);
  await refused("POST", `/cases/${row.id}/close`, {}, "farhana", /made public/);
  await ok("POST", `/cases/${row.id}/close`, { publicDisclosure: "NOT_AGREED" }, "farhana");
  assert.equal((await db.case.findUniqueOrThrow({ where: { id: row.id } })).status, "CLOSED");

  // §9.8.5: the complaint's handling is confidential; the client's activity feed never shows it.
  const feed = JSON.stringify(await ok("GET", "/activity", undefined, "cara"));
  assert.ok(!feed.includes(reference), "case history is not in the client's feed");

  // A complaint found not valid is closed on its reasons, which the complainant is sent.
  const { reference: other } = await ok("POST", `/public/${slug}/cases`, { kind: "COMPLAINT", subject: "Slow invoices", description: "Not about certification", raisedByName: "Al", raisedByEmail: "al@x.example" }, "");
  const invalid = await db.case.findFirstOrThrow({ where: { reference: other } });
  await refused("POST", `/cases/${invalid.id}/validate`, { valid: false }, "farhana", /reasons/);
  await ok("POST", `/cases/${invalid.id}/validate`, { valid: false, note: "This concerns a supplier, not our certification work." }, "farhana");
  await ok("POST", `/cases/${invalid.id}/close`, {}, "farhana");
});

// ------------------------------------------------------------ §9.5.1.1

test("someone who audited the client cannot suspend, withdraw or restore its certificate", async () => {
  const cycle = await client("Suspend Me Ltd", "sue@suspend.example", "CERTIFIED");
  const visit = await db.auditEvent.create({ data: { cycleId: cycle.id, type: "STAGE2", status: "COMPLETE" } });
  await db.auditTeamMember.create({ data: { auditEventId: visit.id, userId: ids.dina, role: "TEAM_LEADER" } });
  await refused("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "dina", /audit team/);
  await refused("POST", `/cycles/${cycle.id}/transition`, { to: "WITHDRAWN" }, "dina", /audit team/);
  await ok("POST", `/cycles/${cycle.id}/transition`, { to: "SUSPENDED" }, "rashed");
  await refused("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "dina", /audit team/);
});

// ---------------------------------------------------------- §9.6.3.2.4–5

/** A cycle awaiting the recertification decision, its certificate lapsed `daysAgo` days. */
async function lapsed(name, daysAgo) {
  const cycle = await client(name, `${name.split(" ")[0].toLowerCase()}@lapse.example`, "RECERTIFICATION");
  const expiryDate = new Date(Date.now() - daysAgo * DAY);
  await db.certificate.create({
    data: { bodyId, cycleId: cycle.id, number: `C-${name}`, schemes: "ISO9001", scope: "Test", issueDate: new Date(expiryDate.getTime() - 3 * 365 * DAY), expiryDate, status: "EXPIRED" },
  });
  const visit = await db.auditEvent.create({
    data: { cycleId: cycle.id, type: "RECERTIFICATION", status: "COMPLETE", actualEnd: new Date(Date.now() - 2 * DAY), planSentAt: new Date(), planAgreedAt: new Date() },
  });
  await db.auditTeamMember.create({ data: { auditEventId: visit.id, userId: ids.kamal, role: "TEAM_LEADER" } });
  await db.formRecord.create({ data: { cycleId: cycle.id, templateKey: "audit-report", scope: visit.id, templateVersion: "1", submittedAt: new Date() } });
  await ok("POST", `/cycles/${cycle.id}/reviews`, { type: "DECISION", outcome: "APPROVED", comments: "Restore" }, "rashed");
  return { cycle, expiryDate };
}

test("restored within six months of expiry, the certificate keeps the prior cycle's dates; after six months it cannot be", async () => {
  const { cycle, expiryDate } = await lapsed("Late Ltd", 40);
  await ok("POST", `/cycles/${cycle.id}/transition`, { to: "CERTIFIED" }, "rashed");
  const cert = await db.certificate.findUniqueOrThrow({ where: { cycleId: cycle.id } });
  assert.equal(cert.status, "ACTIVE");
  const expected = new Date(expiryDate);
  expected.setMonth(expected.getMonth() + 36);
  assert.equal(cert.expiryDate.toISOString().slice(0, 10), expected.toISOString().slice(0, 10), "three years on from the old expiry, not from today");

  const { cycle: tooLate } = await lapsed("Toolate Ltd", 200);
  await refused("POST", `/cycles/${tooLate.id}/transition`, { to: "CERTIFIED" }, "rashed", /more than six months ago/);
});

test("when a certificate expires the client is told what it means and by when it can be restored", async () => {
  const cycle = await client("Expiring Ltd", "eli@expiring.example", "CERTIFIED");
  await db.certificate.create({
    data: { bodyId, cycleId: cycle.id, number: "C-EXP-1", schemes: "ISO9001", scope: "Test", issueDate: new Date(Date.now() - 1100 * DAY), expiryDate: new Date(Date.now() - DAY), status: "ACTIVE" },
  });
  await app.get(Sweeps).run();
  assert.equal((await db.certificate.findUniqueOrThrow({ where: { cycleId: cycle.id } })).status, "EXPIRED");
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: "eli@expiring.example", kind: "CERTIFICATE_EXPIRED" } });
  assert.match(mail.bodyHtml, /must not be used/);
  assert.match(mail.bodyHtml, /restore the certificate/);
});
