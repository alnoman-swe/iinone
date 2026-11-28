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
 * The routes the other suites leave out: logout, invites, link misuse, the
 * people admin and the platform's per-user tools.
 */
const schema = `test_features_${process.pid}`;
const base0 = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base0}${base0.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

let app;
let db;
let base;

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
const login = async (email, password = "password1") => cookieOf(await call("POST", "/auth/login", { email, password }));
const linkFor = async (email) => {
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: email, kind: "AUTH" }, orderBy: { createdAt: "desc" } });
  return mail.bodyHtml.match(/set-password\/([\w-]+)/)[1];
};

let admin;

test("signup validates its input", async () => {
  const ok = { bodyName: "Feat Cert", name: "Fay", email: "fay@feat.example", password: "password1" };
  assert.equal((await call("POST", "/auth/signup", { ...ok, password: "short" })).status, 400);
  assert.equal((await call("POST", "/auth/signup", { ...ok, email: "not-an-email" })).status, 400);
  assert.equal((await call("POST", "/auth/signup", { ...ok, bodyName: "  " })).status, 400);
  const res = await call("POST", "/auth/signup", ok);
  assert.equal(res.status, 201);
  admin = cookieOf(res);
  const taken = await call("POST", "/auth/signup", { ...ok, email: "x@feat.example" });
  assert.match((await taken.json()).message, /web address is taken/);
});

test("login ignores email case; logout kills the session server-side", async () => {
  const c = await login("FAY@Feat.Example");
  assert.equal((await call("GET", "/auth/me", undefined, c)).status, 200);
  const out = await call("POST", "/auth/logout", undefined, c);
  assert.equal(out.status, 204);
  assert.match(out.headers.getSetCookie()[0], /session=;/);
  assert.equal((await call("GET", "/auth/me", undefined, c)).status, 401);
  assert.equal((await call("POST", "/auth/logout")).status, 204); // no cookie is fine
});

test("a reset link refuses a short password and a garbage token, and signs other devices out", async () => {
  const other = await login("fay@feat.example");
  assert.equal((await call("POST", "/auth/forgot", { email: "FAY@feat.example" })).status, 204);
  const token = await linkFor("fay@feat.example");
  assert.equal((await call("POST", "/auth/set-password", { token: "nope", password: "password9" })).status, 400);
  assert.equal((await call("POST", "/auth/set-password", { token, password: "short" })).status, 400);
  const set = await call("POST", "/auth/set-password", { token, password: "password1" }); // short attempt did not burn it
  assert.equal(set.status, 200);
  assert.equal((await set.json()).home, "/work");
  assert.equal((await call("GET", "/auth/me", undefined, other)).status, 401);
  admin = cookieOf(set);
});

test("an expired reset link is refused", async () => {
  await call("POST", "/auth/forgot", { email: "fay@feat.example" });
  const token = await linkFor("fay@feat.example");
  await db.authToken.updateMany({ where: { usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call("POST", "/auth/set-password", { token, password: "password1" })).status, 400);
});

test("an expired session is refused", async () => {
  const c = await login("fay@feat.example");
  const me = await (await call("GET", "/auth/me", undefined, c)).json();
  await db.session.updateMany({ where: { userId: me.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call("GET", "/auth/me", undefined, c)).status, 401);
  admin = await login("fay@feat.example");
});

let audId;

test("people: invite → set password → sign in; resend; edit roles; delete", async () => {
  const dupe = await call("POST", "/settings/people", { name: "Fay2", email: "fay@feat.example", roles: ["AUDITOR"] }, admin);
  assert.equal(dupe.status, 400);

  ({ id: audId } = await (await call("POST", "/settings/people", { name: "Aud", email: "aud@feat.example", roles: ["AUDITOR"] }, admin)).json());
  assert.equal((await call("POST", "/auth/login", { email: "aud@feat.example", password: "" })).status, 401);

  const set = await call("POST", "/auth/set-password", { token: await linkFor("aud@feat.example"), password: "password1" });
  assert.equal(set.status, 200);
  assert.equal((await (await call("GET", `/settings/people/${audId}`, undefined, admin)).json()).user.active, true);

  // Resend to an active person is a reset, not an invite.
  assert.equal((await call("POST", `/settings/people/${audId}/invite`, undefined, admin)).status, 204);
  const mail = await db.emailMessage.findFirstOrThrow({ where: { to: "aud@feat.example" }, orderBy: { createdAt: "desc" } });
  assert.match(mail.subject, /Reset/);

  assert.equal(
    (await call("PUT", `/settings/people/${audId}`, { name: "Aud Two", email: "aud@feat.example", roles: ["AUDITOR", "TECHNICAL_REVIEWER"], competences: ["ISO9001"] }, admin)).status,
    204,
  );
  const u = await db.user.findUniqueOrThrow({ where: { id: audId } });
  assert.equal(u.roles, "AUDITOR,TECHNICAL_REVIEWER");
  assert.equal(u.competences, "ISO9001");

  const { id: tmp } = await (await call("POST", "/settings/people", { name: "Tmp", email: "tmp@feat.example", roles: ["SALES"] }, admin)).json();
  assert.equal((await call("DELETE", `/settings/people/${tmp}`, undefined, admin)).status, 204);
  assert.equal((await call("GET", `/settings/people/${tmp}`, undefined, admin)).status, 404);
});

test("people: an edit cannot blank the name, or take another's email", async () => {
  const put = (body) => call("PUT", `/settings/people/${audId}`, { name: "Aud Two", email: "aud@feat.example", roles: ["AUDITOR"], ...body }, admin);
  assert.equal((await put({ name: "  " })).status, 400, "blank name");
  assert.equal((await put({ email: "" })).status, 400, "blank email");
  assert.equal((await put({ email: "fay@feat.example" })).status, 400, "duplicate email");
  // No roles is how someone is deactivated (settings-access.ts), so it is allowed.
  assert.equal((await put({ roles: [] })).status, 204);
  await put({});
});

test("people: an admin cannot delete or demote themselves", async () => {
  const me = await (await call("GET", "/auth/me", undefined, admin)).json();
  const demote = await call("PUT", `/settings/people/${me.id}`, { name: me.name, email: me.email, roles: ["AUDITOR"] }, admin);
  assert.equal(demote.status, 400, "self-demote");
  assert.equal((await call("DELETE", `/settings/people/${me.id}`, undefined, admin)).status, 400, "self-delete");
});

test("declarations can be removed", async () => {
  const org = await (await call("POST", "/clients", { name: "Delta Ltd", employees: 5 }, admin)).json();
  assert.equal((await call("POST", `/settings/people/${audId}/declarations`, { organizationId: org.id, reason: "Cousin" }, admin)).status, 204);
  const d = await db.impartialityDeclaration.findFirstOrThrow({ where: { userId: audId } });
  assert.equal((await call("DELETE", `/settings/declarations/${d.id}`, undefined, admin)).status, 204);
  assert.equal(await db.impartialityDeclaration.count({ where: { userId: audId } }), 0);
});

test("templates: an unused one archives", async () => {
  const { key } = await (await call("POST", "/settings/templates", { name: "Scratch" }, admin)).json();
  assert.equal((await call("POST", `/settings/templates/${key}/archive`, undefined, admin)).status, 204);
  assert.equal((await db.formTemplate.findFirstOrThrow({ where: { key } })).archived, true);
});

test("a non-admin can read settings but change none of it", async () => {
  const aud = await login("aud@feat.example");
  assert.equal((await call("GET", "/settings/body", undefined, aud)).status, 200);
  const writes = [
    ["PUT", "/settings/identity", { tradingName: "Hijack" }],
    ["PUT", "/settings/billing", { paymentTermsDays: 5 }],
    ["PUT", "/settings/fees", { dayRate: 1 }],
    ["POST", "/settings/people", { name: "X", email: "x2@feat.example", roles: ["ADMIN"] }],
    ["PUT", `/settings/people/${audId}`, { name: "Aud", email: "aud@feat.example", roles: ["ADMIN"] }],
    ["DELETE", `/settings/people/${audId}`],
    ["POST", "/settings/schemes/ISO9001/sign-off", { controlledCopy: "x" }],
  ];
  for (const [m, p, b] of writes) assert.equal((await call(m, p, b, aud)).status, 403, `${m} ${p}`);
});

test("platform: every route is refused to a tenant admin", async () => {
  const me = await (await call("GET", "/auth/me", undefined, admin)).json();
  for (const [m, p] of [
    ["GET", "/platform/overview"],
    ["GET", "/platform/bodies"],
    ["GET", `/platform/bodies/${me.bodyId}`],
    ["POST", `/platform/bodies/${me.bodyId}/suspend`],
    ["POST", `/platform/bodies/${me.bodyId}/reactivate`],
    ["GET", "/platform/users"],
    ["POST", `/platform/users/${me.id}/reset`],
    ["POST", `/platform/users/${me.id}/sign-out`],
    ["POST", `/platform/users/${me.id}/impersonate`],
  ])
    assert.equal((await call(m, p, m === "GET" ? undefined : { reason: "x" }, admin)).status, 403, `${m} ${p}`);
});

const operator = async () => {
  process.env.SUPER_ADMIN_EMAIL = "root@platform.example";
  process.env.SUPER_ADMIN_PASSWORD = "operator-secret";
  return cookieOf(await call("POST", "/auth/login", { email: "root@platform.example", password: "operator-secret" }));
};

test("platform: body detail, user search, reset link, sign-out everywhere", async () => {
  // A plain tenant; later tests use it as one.
  await call("POST", "/auth/signup", { bodyName: "Platform HQ", name: "Ops", email: "ops@platform.example", password: "password1" });
  const ops = await operator();
  assert.equal((await (await call("GET", "/auth/me", undefined, ops)).json()).superAdmin, true);

  const { bodyId } = await db.user.findUniqueOrThrow({ where: { email: "fay@feat.example" } });
  const detail = await call("GET", `/platform/bodies/${bodyId}`, undefined, ops);
  assert.equal(detail.status, 200);
  assert.ok(JSON.stringify(await detail.json()).includes("Feat Cert"));
  assert.equal((await call("GET", "/platform/bodies/nope", undefined, ops)).status, 404);

  const users = await (await call("GET", "/platform/users?q=aud@feat", undefined, ops)).json();
  assert.deepEqual(users.map((u) => u.email), ["aud@feat.example"]);
  assert.ok(users.every((u) => !("passwordHash" in u)));

  const aud = await login("aud@feat.example");
  const reset = await (await call("POST", `/platform/users/${users[0].id}/reset`, undefined, ops)).json();
  assert.match(reset.url, /\/set-password\//);

  const out = await (await call("POST", `/platform/users/${users[0].id}/sign-out`, undefined, ops)).json();
  assert.ok(out.count >= 1);
  assert.equal((await call("GET", "/auth/me", undefined, aud)).status, 401);
  assert.equal((await call("POST", "/platform/users/nope/sign-out", undefined, ops)).status, 404);

  const trail = await db.auditLog.findMany({ where: { bodyId, action: { startsWith: "Platform:" } } });
  assert.ok(trail.length >= 2);
});

test("an operator impersonating keeps the console, and logout ends it", async () => {
  const ops = await operator();
  const fay = await db.user.findUniqueOrThrow({ where: { email: "fay@feat.example" } });
  const as = cookieOf(await call("POST", `/platform/users/${fay.id}/impersonate`, undefined, ops));
  assert.equal((await call("GET", "/platform/overview", undefined, as)).status, 403);
  assert.equal((await call("POST", "/auth/logout", undefined, as)).status, 204);
  assert.equal((await call("GET", "/auth/me", undefined, as)).status, 401);
});

test("a hand-made client user lands on the portal", async () => {
  const org = await db.organization.findFirstOrThrow({ where: { name: "Delta Ltd" } });
  await db.user.create({
    data: { bodyId: org.bodyId, organizationId: org.id, name: "Del", email: "del@delta.example", roles: "CLIENT", passwordHash: await hashPassword("password1") },
  });
  const res = await call("POST", "/auth/login", { email: "del@delta.example", password: "password1" });
  assert.equal((await res.json()).home, "/portal");
  assert.equal((await call("GET", "/settings/body", undefined, cookieOf(res))).status, 403);
});

test("SaaS mail: each body sends under its own name, replies go to its own inbox", async () => {
  // Fay is back to admin; give two bodies their own reply addresses.
  await db.user.update({ where: { email: "fay@feat.example" }, data: { roles: "ADMIN" } });
  const fay = await login("fay@feat.example");
  assert.equal((await call("PUT", "/settings/identity", { tradingName: "Feat Cert", email: "office@feat.example" }, fay)).status, 204);
  const ops = await login("ops@platform.example");
  await call("PUT", "/settings/identity", { tradingName: "Platform HQ", email: "help@hq.example" }, ops);

  // Catch what would reach Resend instead of sending it.
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("api.resend.com")) {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "re_test" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url, init);
  };
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.EMAIL_FROM = "mail@iinone.example";
  try {
    await call("POST", "/auth/forgot", { email: "aud@feat.example" });
    await call("POST", "/auth/forgot", { email: "ops@platform.example" });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
  }
  const [a, b] = sent;
  assert.equal(a.from, '"Feat Cert" <mail@iinone.example>');
  assert.equal(a.reply_to ?? a.replyTo, "office@feat.example");
  assert.equal(b.from, '"Platform HQ" <mail@iinone.example>');
  assert.equal(b.reply_to ?? b.replyTo, "help@hq.example");

  // Each body's outbox holds only its own mail.
  const { bodyId } = await db.user.findUniqueOrThrow({ where: { email: "fay@feat.example" } });
  const outbox = await db.emailMessage.findMany({ where: { bodyId }, select: { to: true } });
  assert.ok(outbox.every((m) => !m.to.includes("platform.example")));
});

test("SaaS: invites and references carry the body, not the platform", async () => {
  const fay = await login("fay@feat.example");
  await call("POST", "/settings/people", { name: "New", email: "new@feat.example", roles: ["SALES"] }, fay);
  const invite = await db.emailMessage.findFirstOrThrow({ where: { to: "new@feat.example" } });
  assert.match(invite.subject, /^Feat Cert has invited you/);

  const org = await (await call("POST", "/clients", { name: "Epsilon", employees: 3 }, fay)).json();
  const cycle = await (await call("POST", `/clients/${org.id}/cycles`, { standards: ["ISO9001"] }, fay)).json();
  const { reference } = await db.certificationCycle.findUniqueOrThrow({ where: { id: cycle.id } });
  assert.match(reference, /^FEAT-CERT-\d{4}-0001$/);
});
