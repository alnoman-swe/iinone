import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";
import { Sweeps } from "../dist/cycles/sweeps.js";
import { InvoicesService } from "../dist/invoices/invoices.service.js";

/** Repros for bugs in the sweeps, dunning and booking automations. Each test asserts the CORRECT behaviour. */
const schema = `test_zzauto_${process.pid}`;
const base0 = process.env.DATABASE_URL;
if (!/localhost|127\.0\.0\.1/.test(base0 ?? "")) throw new Error("Refusing to run against a non-local DATABASE_URL");
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app, db, base, cookie, bodyId, bodySlug, me;
const DAY = 86_400_000;

before(async () => {
  app = setup(await NestFactory.create(AppModule, { logger: false, rawBody: true }));
  await app.listen(0);
  base = `${await app.getUrl()}/api`;
  db = app.get(PrismaService);
  const res = await call("POST", "/auth/signup", { bodyName: "Auto Cert", name: "Ann", email: "ann@auto.example", password: "password1" });
  cookie = res.headers.getSetCookie()[0].split(";")[0];
  me = await (await call("GET", "/auth/me")).json();
  const b = await db.certificationBody.findFirstOrThrow();
  bodyId = b.id;
  bodySlug = b.slug;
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
const pub = (path, body) =>
  fetch(`${base}/public/${bodySlug}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const overdueInvoice = async (name, number) => {
  const { id } = await (await call("POST", "/cycles", { name, contactEmail: `ap@${number.toLowerCase()}.example` })).json();
  return db.invoice.create({
    data: {
      bodyId, cycleId: id, number, status: "ISSUED",
      issueDate: new Date(Date.now() - 60 * DAY), dueDate: new Date(Date.now() - 40 * DAY),
      lines: { create: [{ label: "Stage 1", unit: 1000 }] },
    },
  });
};

test("BUG dunning: a pay-link failure after the claim loses that reminder forever and stops the rest of the sweep", async () => {
  const a = await overdueInvoice("Dun A Ltd", "ZZ-INV-A");
  const b = await overdueInvoice("Dun B Ltd", "ZZ-INV-B");
  const inv = app.get(InvoicesService);
  const real = inv.ensureIntent;
  // A payment provider outage (PAYMENT_PROVIDER=stripe, network error) on the first invoice reached.
  let first = true;
  inv.ensureIntent = async function (...args) {
    if (first) { first = false; throw new Error("provider timeout"); }
    return real.apply(this, args);
  };
  await app.get(Sweeps).run();
  inv.ensureIntent = real;
  await app.get(Sweeps).run(); // provider back

  for (const i of [a, b]) {
    const emails = await db.emailMessage.count({ where: { invoiceId: i.id, kind: "REMINDER" } });
    assert.equal(emails, 1, `${i.number}: expected its overdue reminder to go out once the provider is back, got ${emails} email(s); reminders=${JSON.stringify(await db.reminder.findMany({ where: { invoiceId: i.id }, select: { step: true, emailId: true } }))}`);
  }
});

test("BUG booking: two strangers posting the same slot at once both get it", async () => {
  const windows = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, from: "00:00", to: "23:59" }));
  const link = await (await call("POST", "/booking-links", { name: "Race call", windows, noticeHours: 1, horizonDays: 7, active: true })).json();
  const { slots } = await (await fetch(`${base}/public/${bodySlug}/book/race-call`)).json();
  const start = slots[3];
  const results = await Promise.all(
    [1, 2, 3, 4].map((n) => pub("/book/race-call", { start, contactName: `P${n}`, contactEmail: `p${n}@race.example` })),
  );
  const ok = results.filter((r) => r.ok).length;
  const booked = await db.appointment.count({ where: { bookingLinkId: link.id, start: new Date(start), status: { in: ["REQUESTED", "CONFIRMED"] } } });
  assert.equal(booked, 1, `${ok} of 4 concurrent posts succeeded; ${booked} live appointments now share ${start}`);
});

test("BUG booking: a meeting already in progress does not block the slots it overlaps", async () => {
  const windows = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, from: "00:00", to: "23:59" }));
  await call("POST", "/booking-links", { name: "Owned call", windows, ownerId: me.id, noticeHours: 0, horizonDays: 2, durationMins: 30, active: true });
  // The owner's two-hour meeting started five minutes ago.
  const start = new Date(Date.now() - 5 * 60_000);
  await db.appointment.create({
    data: { bodyId, ownerId: me.id, kind: "MEETING", title: "Long meeting", start, durationMins: 120, status: "CONFIRMED", token: `tok-${Date.now()}` },
  });
  const end = start.getTime() + 120 * 60_000;
  const { slots } = await (await fetch(`${base}/public/${bodySlug}/book/owned-call`)).json();
  const clashing = slots.filter((s) => new Date(s).getTime() < end);
  assert.deepEqual(clashing, [], "offered slots overlap the owner's ongoing meeting");
});

test("BUG appointments: the public cancel link rewrites a completed meeting as cancelled (and emails the client)", async () => {
  const appt = await db.appointment.create({
    data: {
      bodyId, kind: "MEETING", title: "Held last week", start: new Date(Date.now() - 7 * DAY), durationMins: 30,
      status: "COMPLETED", contactEmail: "held@done.example", token: `done-${Date.now()}`,
    },
  });
  const res = await pub(`/appointment/${appt.token}/cancel`, { reason: "never happened" });
  const after = await db.appointment.findUniqueOrThrow({ where: { id: appt.id } });
  assert.equal(after.status, "COMPLETED", `status after public cancel (HTTP ${res.status}): ${after.status}`);
});

test.todo("POLICY? audit notices go to a SUSPENDED cycle — decide: remind suspended clients or not", async () => {
  const { id } = await (await call("POST", "/cycles", { name: "Suspended Co", contactEmail: "qa@susp.example" })).json();
  // Surveillance 1 due in 20 days: decision 12 months minus 20 days ago.
  const due = new Date(Date.now() + 20 * DAY);
  const decision = new Date(Date.UTC(due.getUTCFullYear() - 1, due.getUTCMonth(), due.getUTCDate()));
  await db.certificationCycle.update({ where: { id }, data: { state: "SUSPENDED", decisionDate: decision, expiryDate: new Date(decision.getTime() + 3 * 365 * DAY) } });
  await app.get(Sweeps).run();
  assert.equal(await db.auditReminder.count({ where: { cycleId: id } }), 0, "a suspended client was sent an advance audit notice");
});
