import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";
import { Sweeps } from "../dist/cycles/sweeps.js";

/** Frozen document snapshots, the public certificate check, the scheduled sweeps. */
const schema = `test_snap_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app, db, base, cookie;

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await call("POST", "/auth/signup", { bodyName: "Snap Cert", name: "Sam", email: "sam@snap.example", password: "password1" });
  cookie = res.headers.getSetCookie()[0].split(";")[0];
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

test("submitting a form writes a verified snapshot that later edits cannot touch", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Frozen Ltd" })).json();
  assert.equal((await call("POST", `/cycles/${id}/transition`, { to: "APPLICATION" })).status, 204);
  assert.equal((await call("PUT", `/cycles/${id}/forms/application`, { data: { orgName: "Frozen Ltd" } })).status, 204);
  assert.equal((await call("POST", `/cycles/${id}/forms/application/submit`, {})).status, 204);

  const { cycle } = await (await call("GET", `/cycles/${id}/documents`)).json();
  assert.equal(cycle.documents.length, 1);
  const [listed] = cycle.documents;
  assert.equal(listed.type, "FORM:application");
  assert.equal(listed.version, 1);
  assert.equal(listed.snapshot, undefined, "the list leaves the payload out");

  const snap = await (await call("GET", `/cycles/${id}/snapshots/${listed.id}`)).json();
  assert.equal(snap.verified, true);
  assert.equal(snap.snapshot.data.orgName, "Frozen Ltd");
  assert.equal(snap.snapshot.submittedBy, "Sam");

  // Reopen, edit, resubmit: v1 is untouched, v2 carries the edit.
  await call("POST", `/cycles/${id}/transition`, { to: "APPLICATION" });
  const reopen = await call("POST", `/cycles/${id}/forms/application/reopen`, {});
  assert.ok(reopen.ok, `reopen ${reopen.status}`);
  await call("PUT", `/cycles/${id}/forms/application`, { data: { orgName: "Thawed Ltd" } });
  await call("POST", `/cycles/${id}/forms/application/submit`, {});
  const docs = await db.document.findMany({ where: { cycleId: id }, orderBy: { version: "asc" } });
  assert.deepEqual(docs.map((d) => d.version), [1, 2]);
  assert.equal(JSON.parse(docs[0].snapshot).data.orgName, "Frozen Ltd");
  assert.equal(JSON.parse(docs[1].snapshot).data.orgName, "Thawed Ltd");

  // Tampering in the database shows.
  await db.document.update({ where: { id: listed.id }, data: { snapshot: docs[0].snapshot.replace("Frozen", "Forged") } });
  assert.equal((await (await call("GET", `/cycles/${id}/snapshots/${listed.id}`)).json()).verified, false);
});

test("a snapshot is only reachable through its own cycle", async () => {
  const { id: other } = await (await call("POST", "/cycles", { name: "Elsewhere Ltd" })).json();
  const doc = await db.document.findFirstOrThrow();
  assert.equal((await call("GET", `/cycles/${other}/snapshots/${doc.id}`)).status, 404);
});

test("anyone can check a certificate by number, and learn only what it prints", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Certified Co" })).json();
  const { bodyId } = await db.certificationCycle.findUniqueOrThrow({ where: { id } });
  const { slug } = await db.certificationBody.findUniqueOrThrow({ where: { id: bodyId } });
  const day = 86_400_000;
  await db.certificate.create({
    data: { bodyId, cycleId: id, number: "SNAP/CERT/QM/2026/0001", schemes: "ISO9001", scope: "Widgets", issueDate: new Date(), expiryDate: new Date(Date.now() + day) },
  });
  const verify = (n) => fetch(`${base}/public/${slug}/certificates/verify?number=${encodeURIComponent(n)}`);

  const res = await verify(" SNAP/CERT/QM/2026/0001 ");
  assert.equal(res.status, 200, "no session needed");
  const cert = await res.json();
  assert.equal(cert.status, "ACTIVE");
  assert.equal(cert.organization, "Certified Co");
  assert.equal(cert.cycleId, undefined);

  await db.certificate.update({ where: { cycleId: id }, data: { expiryDate: new Date(Date.now() - day) } });
  assert.equal((await (await verify("SNAP/CERT/QM/2026/0001")).json()).status, "EXPIRED");

  assert.equal((await verify("NOPE/1")).status, 404);
  assert.equal((await fetch(`${base}/public/no-such-body/certificates/verify?number=SNAP/CERT/QM/2026/0001`)).status, 404);
});

test("the scheduled sweep chases an overdue invoice once, as the system", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Late Payer Ltd", contactEmail: "ap@late.example" })).json();
  const { bodyId } = await db.certificationCycle.findUniqueOrThrow({ where: { id } });
  const invoice = await db.invoice.create({
    data: {
      bodyId, cycleId: id, number: "SNAP-INV-1", status: "ISSUED",
      issueDate: new Date(Date.now() - 60 * 86_400_000), dueDate: new Date(Date.now() - 40 * 86_400_000),
      lines: { create: [{ label: "Stage 1", unit: 1000 }] },
    },
  });
  const sweeps = app.get(Sweeps);
  await sweeps.run();
  await sweeps.run();

  assert.equal(await db.reminder.count({ where: { invoiceId: invoice.id } }), 1, "a second tick sends nothing new");
  const logged = await db.auditLog.findFirstOrThrow({ where: { cycleId: id, action: { startsWith: "Reminder" } } });
  assert.equal(logged.actorId, null);
});

test("only someone competent for every standard may audit; experts and observers are exempt", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Two Standards Ltd" })).json();
  await db.certificationCycle.update({ where: { id }, data: { schemes: JSON.stringify([{ scheme: "ISO9001" }, { scheme: "ISO27001" }]) } });
  const visit = await db.auditEvent.create({ data: { cycleId: id, type: "STAGE1" } });
  const me = await (await call("GET", "/auth/me")).json();
  const assign = (role) => call("POST", `/audits/${visit.id}/team`, { userId: me.id, role });
  const person = (competences) =>
    call("PUT", `/settings/people/${me.id}`, { name: me.name, email: me.email, roles: me.roles, competences });

  const refused = await assign("TEAM_LEADER");
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).message, /ISO 9001, ISO\/IEC 27001 \(ISO 17021-1 §7\.1\)/);
  assert.ok((await assign("OBSERVER")).ok, "observers need no competence");
  await db.auditTeamMember.deleteMany({ where: { auditEventId: visit.id } }); // one seat per person per visit

  assert.ok((await person(["ISO9001", "NOT_A_SCHEME"])).ok);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: me.id } })).competences, "ISO9001", "unknown codes dropped");
  assert.match((await (await assign("AUDITOR")).json()).message, /ISO\/IEC 27001/);

  assert.ok((await person(["ISO9001", "ISO27001"])).ok);
  assert.ok((await assign("AUDITOR")).ok);
  assert.ok(await db.auditLog.findFirst({ where: { action: "Competence updated" } }));

  // A person form saved without the field leaves competences alone.
  await call("PUT", `/settings/people/${me.id}`, { name: me.name, email: me.email, roles: me.roles });
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: me.id } })).competences, "ISO9001,ISO27001");
});
