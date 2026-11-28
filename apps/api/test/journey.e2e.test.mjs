import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";

/**
 * One client, start to finish, through the API exactly as each person uses it:
 * a website enquiry from Nile Packaging becomes a lead, is worked on the sales
 * board, applies through the portal, is quoted, signs, pays, is audited
 * (Stage 1, Stage 2), reviewed, decided, certified, surveilled twice and
 * recertified. Each step is done by the role that does it in real life.
 * The database is read to find ids and outbox links, and written once: to age
 * the initial decision by the three years recertification assumes.
 */
const schema = `test_journey_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
delete process.env.RESEND_API_KEY; // mail goes to the outbox, where the test reads it
process.env.PAYMENT_PROVIDER = "manual";
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

const DAY = 86_400_000;
const isoDay = (offset) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
const SIGNATURE = `data:image/png;base64,${Buffer.from("a drawn signature").toString("base64")}`;

let app, db, base, slug;
const who = {}; // cookies by person
const ids = {}; // user ids by person
let cycleId, orgId;

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
});
after(async () => {
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await app.close();
});

const call = (method, path, body, cookie = "") =>
  fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", cookie }, body: body && JSON.stringify(body) });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(";")[0];

/** A call that must succeed; on failure the API's own message is the assertion. */
async function ok(method, path, body, as) {
  const res = await call(method, path, body, who[as]);
  const text = await res.text();
  assert.ok(res.ok, `${as}: ${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
/** A call that must be refused, with a message matching `why`. */
async function refused(method, path, body, as, why) {
  const res = await call(method, path, body, who[as]);
  const text = await res.text();
  assert.ok(res.status >= 400 && res.status < 500, `${as}: ${method} ${path} should be refused, got ${res.status} ${text}`);
  if (why) assert.match(text, why);
}
const move = (to, as) => ok("POST", `/cycles/${cycleId}/transition`, { to }, as);
const state = async () => (await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } })).state;
const linkFor = async (email) => {
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: email, kind: "AUTH" }, orderBy: { createdAt: "desc" } });
  return mail.bodyHtml.match(/set-password\/([\w-]+)/)[1];
};
async function claim(person, email) {
  const res = await call("POST", "/auth/set-password", { token: await linkFor(email), password: "password1" });
  assert.equal(res.status, 200, `${person} set a password`);
  who[person] = cookieOf(res);
  ids[person] = (await ok("GET", "/auth/me", undefined, person)).id;
  return res;
}
const visitOf = async (type) =>
  db.auditEvent.findFirstOrThrow({ where: { cycleId, type }, orderBy: { createdAt: "desc" } });

/**
 * Plan → team → days → audit plan sent and agreed by the client (after
 * Stage 1, §9.2.3) → (findings) → report complete → submit report.
 */
async function runAudit(type, { days, findings = [] } = {}) {
  // Entering the stage planned the visit; nobody had to remember to.
  const visit = await visitOf(type);
  assert.equal(visit.status, "PLANNED", `${type} visit opened with its stage`);
  await ok("POST", `/audits/${visit.id}/team`, { userId: ids.kamal, role: "TEAM_LEADER" }, "farhana");
  for (const d of days) await ok("POST", `/audits/${visit.id}/days`, { date: isoDay(d), days: 1 }, "farhana");
  if (type !== "STAGE1") {
    await ok("PUT", `/cycles/${cycleId}/forms/audit-plan`, { scope: visit.id, data: { objectives: "a) conformity", scope: "Whole site" } }, "kamal");
    await ok("POST", `/cycles/${cycleId}/forms/audit-plan/submit`, { scope: visit.id }, "kamal");
    await ok("POST", `/portal/audits/${visit.id}/plan`, { answer: "AGREE" }, "laila");
  }
  for (const f of findings) await ok("POST", `/audits/${visit.id}/findings`, f, "kamal");
  return visit;
}
async function report(visit, conclusion) {
  await ok("POST", `/audits/${visit.id}/complete`, { conclusion, recommendation: "Recommend continuation" }, "kamal");
  await ok("PUT", `/cycles/${cycleId}/forms/audit-report`, { scope: visit.id, data: { summary: conclusion } }, "kamal");
  await ok("POST", `/cycles/${cycleId}/forms/audit-report/submit`, { scope: visit.id }, "kamal");
}
async function settleAllInvoices(as = "imran") {
  const { rows } = await ok("GET", `/cycles/${cycleId}/invoices`, undefined, as);
  for (const { invoice } of rows.filter((r) => r.invoice.status === "DRAFT")) await ok("POST", `/invoices/${invoice.id}/issue`, undefined, as);
  const after = (await ok("GET", `/cycles/${cycleId}/invoices`, undefined, as)).rows;
  for (const r of after.filter((r) => r.totals.balance > 0))
    await ok("POST", `/invoices/${r.invoice.id}/payments`, { amount: r.totals.balance, method: "BANK_TRANSFER", reference: `TT-${r.invoice.number}` }, as);
}

// ---------------------------------------------------------------- the body

test("a certification body signs up and invites its team", async () => {
  const res = await call("POST", "/auth/signup", { bodyName: "Journey Cert", name: "Imran", email: "imran@journey.example", password: "password1" });
  assert.equal(res.status, 201);
  who.imran = cookieOf(res);
  ({ bodyId: ids.body, id: ids.imran } = await ok("GET", "/auth/me", undefined, "imran"));
  ({ slug } = await db.certificationBody.findUniqueOrThrow({ where: { id: ids.body } }));

  const team = [
    ["sara", "Sara", ["SALES"], []],
    ["farhana", "Farhana", ["SCHEME_MANAGER", "APP_REVIEWER"], []],
    ["kamal", "Kamal", ["AUDITOR"], ["ISO9001"]],
    ["tanvir", "Tanvir", ["TECHNICAL_REVIEWER"], []],
    ["rashed", "Rashed", ["DECISION_MAKER"], []],
  ];
  for (const [key, name, roles, competences] of team) {
    await ok("POST", "/settings/people", { name, email: `${key}@journey.example`, roles, competences }, "imran");
    await claim(key, `${key}@journey.example`);
  }
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: ids.kamal } })).competences, "ISO9001");
});

// ------------------------------------------------------------ lead → sales

test("a stranger enquires on the public site and lands on the board as a lead", async () => {
  const enquiry = {
    name: "Nile Packaging Ltd",
    country: "Bangladesh",
    sector: "Corrugated packaging",
    contactName: "Laila Hossain",
    contactEmail: "laila@nilepack.example",
    contactPhone: "+880 1700 000000",
    employees: 85,
    standards: ["ISO9001"],
    message: "We need ISO 9001 for an export customer by next year.",
  };
  assert.equal((await call("POST", `/public/${slug}/enquire`, enquiry)).status, 204, "no session needed");
  assert.equal((await call("POST", `/public/${slug}/enquire`, { ...enquiry, message: "Following up" })).status, 204);

  const orgs = await db.organization.findMany({ where: { bodyId: ids.body, name: "Nile Packaging Ltd" }, include: { sites: true } });
  assert.equal(orgs.length, 1, "a repeat enquiry does not open a second lead");
  orgId = orgs[0].id;
  assert.equal(orgs[0].sites[0].employees, 85);
  ({ id: cycleId } = await db.certificationCycle.findFirstOrThrow({ where: { organizationId: orgId } }));
  assert.equal(await state(), "LEAD");

  const board = JSON.stringify(await ok("GET", "/pipeline", undefined, "sara"));
  assert.ok(board.includes("Nile Packaging Ltd"), "Sara sees the lead on her board");
  const created = await db.auditLog.findFirstOrThrow({ where: { cycleId, action: "Lead created" } });
  assert.equal(created.actorId, null, "a website lead is attributed to nobody");
});

test("Sales works the lead across the board and converts it", async () => {
  await ok("PUT", `/pipeline/leads/${cycleId}`, {
    ownerId: ids.sara, estimatedValue: 6000, source: "Website enquiry",
    nextAction: "Send application", contactName: "Laila Hossain", contactEmail: "laila@nilepack.example",
    standards: ["ISO9001"], scopeStatement: "Design and manufacture of corrugated packaging",
  }, "sara");
  const stages = await db.pipelineStage.findMany({ where: { bodyId: ids.body }, orderBy: { order: "asc" } });
  const stage = (n) => stages.find((s) => s.name === n).id;
  await refused("POST", `/pipeline/leads/${cycleId}/move`, { stageId: stage("Contacted") }, "kamal");
  for (const n of ["Contacted", "Qualified", "Quote discussed"]) await ok("POST", `/pipeline/leads/${cycleId}/move`, { stageId: stage(n) }, "sara");
  assert.equal(await state(), "LEAD");
  await ok("POST", `/pipeline/leads/${cycleId}/move`, { stageId: stage("Converted") }, "sara");
  assert.equal(await state(), "APPLICATION", "the Converted column opens the application");
});

// ------------------------------------------------------- portal application

test("the client is invited to the portal and submits the application themselves", async () => {
  await ok("POST", `/clients/${orgId}/invite`, undefined, "sara");
  const set = await claim("laila", "laila@nilepack.example");
  assert.equal((await set.json()).home, "/portal");
  await refused("GET", "/pipeline", undefined, "laila");
  await refused("GET", `/cycles/${cycleId}`, undefined, "laila");

  const mine = JSON.stringify(await ok("GET", "/portal/cycles", undefined, "laila"));
  assert.ok(mine.includes(cycleId));

  await ok("PUT", `/cycles/${cycleId}/forms/application`, {
    data: {
      legalName: "Nile Packaging Ltd", country: "Bangladesh", contactName: "Laila Hossain",
      contactEmail: "laila@nilepack.example", standards: ["ISO9001"], totalEmployees: 85,
      scopeStatement: "Design and manufacture of corrugated packaging",
    },
  }, "laila");
  await refused("PUT", `/cycles/${cycleId}/forms/audit-report`, { data: {} }, "laila");
  // The server, not only the browser, holds the client to the required fields.
  await refused("POST", `/cycles/${cycleId}/forms/application/submit`, {}, "laila", /required fields/);
  const record = await db.formRecord.findFirstOrThrow({ where: { cycleId, templateKey: "application" } });
  const { bodyId } = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycleId } });
  const { schema } = await db.formTemplate.findFirstOrThrow({ where: { key: "application", bodyId } });
  const data = JSON.parse(record.data);
  const sample = { number: 1, date: "2026-01-01", boolean: true, table: [{}] };
  for (const f of JSON.parse(schema).sections.flatMap((s) => s.fields))
    if (f.required && (data[f.id] === undefined || data[f.id] === ""))
      data[f.id] = f.options?.length ? (f.type === "multiselect" ? [f.options[0]] : f.options[0]) : (sample[f.type] ?? "Stated");
  await ok("PUT", `/cycles/${cycleId}/forms/application`, { data }, "laila");
  await ok("POST", `/cycles/${cycleId}/forms/application/submit`, {}, "laila");
  assert.equal(await state(), "APPLICATION_REVIEW");
  await refused("PUT", `/cycles/${cycleId}/forms/application`, { data: { legalName: "Changed" } }, "laila", /submitted/);
});

// ---------------------------------------------------- review → APR → quote

test("the scheme manager reviews the application and approves the audit programme", async () => {
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "APR" }, "farhana", /application review/);
  await ok("POST", `/cycles/${cycleId}/reviews`, { type: "APPLICATION", outcome: "APPROVED", comments: "Scope and headcount verified" }, "farhana");
  await move("APR", "farhana");

  await refused("POST", `/cycles/${cycleId}/transition`, { to: "PROPOSAL" }, "farhana", /approved by the scheme manager/);
  const input = { schemes: [{ scheme: "ISO9001", complexity: "MEDIUM" }], sites: [], shifts: { count: 1, identical: true }, adjustments: [], integrated: false };
  const feeInput = { currency: "USD", dayRate: 800, travelDaysPerVisit: 0, travelDayRate: 0, expensesPerVisit: 150, annualFee: 300, applicationFee: 250, certificateFee: 200 };
  await refused("PUT", `/cycles/${cycleId}/apr`, { input, feeInput }, "sara");
  await ok("PUT", `/cycles/${cycleId}/apr`, { input, feeInput }, "farhana");
  const apr = await db.apr.findFirstOrThrow({ where: { cycleId } });
  const derivation = JSON.parse(apr.derivation);
  assert.ok(derivation.initial > 0, `manday engine produced ${derivation.initial} initial days`);
  assert.ok(derivation.stages.SURVEILLANCE > 0 && derivation.stages.RECERTIFICATION > 0);
  await ok("POST", `/aprs/${apr.id}/approve`, undefined, "farhana");
  await move("PROPOSAL", "farhana");
});

test("Sales issues the proposal, the client signs it in the portal, invoices are drafted", async () => {
  await ok("POST", `/cycles/${cycleId}/proposals`, undefined, "sara");
  const proposal = await db.proposal.findFirstOrThrow({ where: { cycleId } });
  assert.ok(proposal.total > 0);
  await refused("POST", `/portal/proposals/${proposal.id}/decide`, { decision: "ACCEPTED" }, "laila", /not awaiting/);
  await ok("POST", `/proposals/${proposal.id}/status`, { status: "SENT" }, "sara");

  await refused("POST", `/portal/proposals/${proposal.id}/decide`, { decision: "ACCEPTED", signerName: "Laila Hossain", consent: true }, "laila", /signature/);
  await ok("POST", `/portal/proposals/${proposal.id}/decide`, {
    decision: "ACCEPTED", signerName: "Laila Hossain", signerTitle: "Managing Director", signature: SIGNATURE, consent: true,
  }, "laila");
  const signed = await db.proposal.findUniqueOrThrow({ where: { id: proposal.id } });
  assert.equal(signed.status, "ACCEPTED");
  assert.equal(signed.signerName, "Laila Hossain");

  const { rows } = await ok("GET", `/cycles/${cycleId}/invoices`, undefined, "sara");
  assert.ok(rows.length >= 4, `the 3-year fee schedule drafted ${rows.length} invoices`);
  assert.ok(rows.every((r) => r.invoice.status === "DRAFT"));

  await refused("POST", `/cycles/${cycleId}/transition`, { to: "CONTRACTED" }, "sara", /impartiality risk/);
  await ok("POST", `/cycles/${cycleId}/risks`, { description: "No prior consultancy with Nile Packaging", likelihood: 1, impact: 1, treatment: "None needed" }, "farhana");
  await move("CONTRACTED", "sara");
});

test("the first invoice is issued, emailed with a pay link, and the client pays online", async () => {
  const { rows } = await ok("GET", `/cycles/${cycleId}/invoices`, undefined, "imran");
  const first = rows.find((r) => r.invoice.scheduleStage === "STAGE1") ?? rows[0];
  await ok("POST", `/invoices/${first.invoice.id}/issue`, undefined, "imran");
  await ok("POST", `/invoices/${first.invoice.id}/email`, undefined, "imran");
  const mail = await db.emailMessage.findFirstOrThrow({ where: { invoiceId: first.invoice.id } });
  assert.equal(mail.to, "laila@nilepack.example");

  const portal = await ok("GET", `/portal/cycles/${cycleId}/invoices`, undefined, "laila");
  const mine = portal.rows.find((r) => r.id === first.invoice.id);
  assert.equal(mine.status, "ISSUED");
  const token = mine.intents[0].token;
  const pdf = await call("GET", `/invoices/${first.invoice.id}/pdf`, undefined, who.laila);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");

  const page = await (await call("GET", `/pay/${slug}/${token}`)).json();
  assert.equal(page.intent.invoice.id, first.invoice.id);
  assert.ok((await call("POST", `/pay/${slug}/${token}/settle`)).ok, "paid from the public link");
  const paid = (await ok("GET", `/cycles/${cycleId}/invoices`, undefined, "imran")).rows.find((r) => r.invoice.id === first.invoice.id);
  assert.equal(paid.totals.balance, 0);
  assert.equal(paid.status, "PAID");
});

// ---------------------------------------------------------- initial audits

test("Stage 1: planned with a team leader, audited, reported", async () => {
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "STAGE1" }, "farhana", /Appoint a team leader/);
  const visit = await runAudit("STAGE1", { days: [-30], findings: [{ type: "OFI", clause: "7.5", description: "Document control could be digitised" }] });
  await move("STAGE1", "farhana");
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "STAGE2" }, "kamal", /not been reported as complete/);
  await ok("POST", `/audits/${visit.id}/complete`, { conclusion: "Ready for Stage 2" }, "kamal");
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "STAGE2" }, "kamal", /Submit the Stage 1 audit report/);
  await ok("PUT", `/cycles/${cycleId}/forms/audit-report`, { scope: visit.id, data: { summary: "Ready for Stage 2" } }, "kamal");
  await ok("POST", `/cycles/${cycleId}/forms/audit-report/submit`, { scope: visit.id }, "kamal");
  await move("STAGE2", "kamal");
});

test("Stage 2: a major is raised, the client answers it in the portal, it is closed", async () => {
  const visit = await runAudit("STAGE2", {
    days: [-20, -19],
    findings: [{ type: "MAJOR", clause: "8.5.1", description: "No release checks on finished goods", evidence: "Batch 4411" }],
  });
  await report(visit, "Conforms subject to closure of S2-01");
  await move("TECHNICAL_REVIEW", "kamal");
  // The file is handed to the reviewer by name; the auditor who moved it is not asked.
  const handoffs = await db.emailMessage.findMany({ where: { kind: "HANDOFF", subject: { contains: "Technical review" } } });
  const reviewers = await db.user.findMany({ where: { id: { in: [ids.tanvir, ids.kamal] } } });
  const emailOf = (id) => reviewers.find((u) => u.id === id).email;
  assert.ok(handoffs.some((m) => m.to === emailOf(ids.tanvir)), "technical reviewer emailed");
  assert.ok(!handoffs.some((m) => m.to === emailOf(ids.kamal)), "the audit team is not asked to review itself");

  const finding = await db.finding.findFirstOrThrow({ where: { auditEventId: visit.id } });
  assert.equal(finding.reference, "S2-01");
  await refused("POST", `/findings/${finding.id}`, { status: "CLOSED" }, "kamal", /correction/);
  await ok("POST", `/portal/findings/${finding.id}/respond`, {
    correction: "Batch 4411 re-inspected", rootCause: "No release procedure", correctiveAction: "Release checklist SOP-17 introduced",
  }, "laila");
  // The technical reviewer cannot pass a file with an open major.
  await ok("POST", `/cycles/${cycleId}/reviews`, { type: "TECHNICAL", outcome: "APPROVED" }, "tanvir");
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "DECISION" }, "tanvir", /major non-conformity/);
  await ok("POST", `/findings/${finding.id}`, { status: "CLOSED" }, "kamal");
});

test("impartiality: the auditor cannot review, the reviewer cannot decide", async () => {
  await refused("POST", `/cycles/${cycleId}/reviews`, { type: "TECHNICAL" }, "kamal", /Technical Reviewer role/);
  await move("DECISION", "tanvir");
  await refused("POST", `/cycles/${cycleId}/reviews`, { type: "DECISION" }, "tanvir", /Decision Maker role/);
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "CERTIFIED" }, "rashed", /certification decision/);
  await ok("POST", `/cycles/${cycleId}/reviews`, { type: "DECISION", outcome: "APPROVED", comments: "Grant ISO 9001" }, "rashed");
  await move("CERTIFIED", "rashed");
});

let certNumber, firstExpiry;

test("the certificate is issued, public to verify, and visible in the portal", async () => {
  const cert = await db.certificate.findUniqueOrThrow({ where: { cycleId } });
  certNumber = cert.number;
  firstExpiry = cert.expiryDate;
  assert.match(cert.number, /\/QM\/\d{4}\/0001$/);
  assert.equal(cert.scope, "Design and manufacture of corrugated packaging");
  const years = (cert.expiryDate - cert.issueDate) / (365 * DAY);
  assert.ok(years > 2.9 && years < 3.1, `valid three years (${years.toFixed(2)})`);

  const verify = await (await call("GET", `/public/${slug}/certificates/verify?number=${encodeURIComponent(certNumber)}`)).json();
  assert.equal(verify.status, "ACTIVE");
  assert.equal(verify.organization, "Nile Packaging Ltd");

  const portal = await ok("GET", `/portal/cycles/${cycleId}/certificate`, undefined, "laila");
  assert.equal(portal.decision.reviewer.name, "Rashed");
  const staff = await ok("GET", `/cycles/${cycleId}/certificate`, undefined, "imran");
  assert.equal(staff.cycle.certificate.number, certNumber);
});

// ------------------------------------------------------ maintaining it

for (const [n, offset] of [[1, -10], [2, -5]]) {
  test(`surveillance ${n}: opened, audited, reported, closed`, async () => {
    await move("SURVEILLANCE", "farhana");
    // Last year's completed surveillance does not close this year's.
    await refused("POST", `/cycles/${cycleId}/transition`, { to: "CERTIFIED" }, "farhana", /not been reported as complete/);
    const findings = n === 2 ? [{ type: "MINOR", clause: "9.2", description: "Internal audit plan missed one process" }] : [];
    const visit = await runAudit("SURVEILLANCE", { days: [offset], findings });
    await report(visit, `Surveillance ${n}: system maintained`);
    if (n === 2) {
      const minor = await db.finding.findFirstOrThrow({ where: { auditEventId: visit.id } });
      await ok("POST", `/portal/findings/${minor.id}/respond`, { correction: "Process added", rootCause: "Plan template outdated", correctiveAction: "Template revised" }, "laila");
      await ok("POST", `/findings/${minor.id}`, { status: "CLOSED" }, "kamal");
    }
    await move("CERTIFIED", "farhana");
    assert.equal((await db.certificate.findUniqueOrThrow({ where: { cycleId } })).status, "ACTIVE");
  });
}

test("recertification: a fresh audit and decision reissue the certificate for three more years", async () => {
  await move("RECERTIFICATION", "farhana");
  const visit = await runAudit("RECERTIFICATION", { days: [-3, -2] });
  await report(visit, "Recertification recommended");
  // Three years pass between the initial decision and recertification; this
  // journey runs in minutes, so the old decision is dated where it belongs.
  await db.review.updateMany({ where: { cycleId, type: "DECISION" }, data: { createdAt: new Date(Date.now() - 3 * 365 * DAY) } });
  // The original decision does not count; recertification needs its own.
  await refused("POST", `/cycles/${cycleId}/transition`, { to: "CERTIFIED" }, "rashed", /recertification decision/);
  await ok("POST", `/cycles/${cycleId}/reviews`, { type: "DECISION", outcome: "APPROVED", comments: "Renew" }, "rashed");
  await move("CERTIFIED", "rashed");

  const cert = await db.certificate.findUniqueOrThrow({ where: { cycleId } });
  assert.equal(cert.number, certNumber, "same certificate number");
  assert.equal(cert.version, 2);
  assert.ok(cert.expiryDate > firstExpiry, "expiry carried forward");
});

// ------------------------------------------------------------- the record

test("every fee is billed and paid; the record holds the whole journey", async () => {
  await settleAllInvoices();
  const { rows } = await ok("GET", `/cycles/${cycleId}/invoices`, undefined, "imran");
  assert.ok(rows.every((r) => r.status === "PAID"), rows.map((r) => `${r.invoice.number}:${r.status}`).join(" "));
  const portal = await ok("GET", `/portal/cycles/${cycleId}/invoices`, undefined, "laila");
  assert.equal(portal.rows.length, rows.length, "the client sees every invoice");

  const moves = (await db.auditLog.findMany({ where: { cycleId, toState: { not: "" } }, orderBy: { at: "asc" } })).map((l) => l.toState);
  assert.deepEqual(moves, [
    "LEAD", "APPLICATION", "APPLICATION_REVIEW", "APR", "PROPOSAL", "CONTRACTED", "STAGE1", "STAGE2",
    "TECHNICAL_REVIEW", "DECISION", "CERTIFIED", "SURVEILLANCE", "CERTIFIED", "SURVEILLANCE", "CERTIFIED",
    "RECERTIFICATION", "CERTIFIED",
  ]);

  const { cycle } = await ok("GET", `/cycles/${cycleId}/documents`, undefined, "imran");
  const types = cycle.documents.map((d) => d.type.split(":").slice(0, 2).join(":"));
  for (const t of ["FORM:application", "PROPOSAL", "FORM:audit-report", "CERTIFICATE"]) assert.ok(types.includes(t), `snapshot ${t}`);
  for (const d of cycle.documents) assert.equal((await ok("GET", `/cycles/${cycleId}/snapshots/${d.id}`, undefined, "imran")).verified, true);

  const portalView = await ok("GET", `/portal/cycles/${cycleId}`, undefined, "laila");
  assert.equal(portalView.state, "CERTIFIED");
  assert.equal(portalView.auditEvents.length, 5, "Stage 1, Stage 2, two surveillances, recertification");
  const search = JSON.stringify(await ok("GET", "/search?q=Nile", undefined, "imran"));
  assert.ok(search.includes("Nile Packaging"));
});
