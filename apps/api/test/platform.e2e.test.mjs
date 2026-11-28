import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../dist/app.module.js";
import { PrismaService } from "../dist/prisma/prisma.service.js";
import { setup } from "../dist/setup.js";

/**
 * The platform console over HTTP: only an operator gets in, and suspending a
 * body locks its people out at once while leaving the operator untouched.
 */
const schema = `test_platform_${process.pid}`;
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

const post = (path, body, cookie = "") =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body ?? {}),
  });
const get = (path, cookie = "") => fetch(`${base}${path}`, { headers: { cookie } });
const cookieOf = (res) => res.headers.getSetCookie()[0].split(";")[0];

const signup = async (bodyName, email) =>
  cookieOf(await post("/auth/signup", { bodyName, name: bodyName, email, password: "password1" }));

let ops;
let tenant;

test("the operator signs in from the environment, not from an account", async () => {
  process.env.SUPER_ADMIN_EMAIL = "ops@platform.example";
  process.env.SUPER_ADMIN_PASSWORD = "operator-secret";
  assert.equal((await post("/auth/login", { email: "ops@platform.example", password: "wrong" })).status, 401);
  const res = await post("/auth/login", { email: " OPS@platform.example", password: "operator-secret" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).home, "/platform");
  ops = cookieOf(res);
  assert.equal(await db.user.count({ where: { email: "ops@platform.example" } }), 0, "no user row behind it");

  const me = await (await get("/auth/me", ops)).json();
  assert.equal(me.superAdmin, true);
  assert.equal(me.bodyId, "");
  // Belongs to no body, so no tenant route will take it.
  assert.equal((await get("/settings/body", ops)).status, 403);
  // Forged or stale tokens get nothing; changing the password revokes the cookie.
  assert.equal((await get("/platform/overview", "session=op.9999999999999.forged")).status, 401);
  process.env.SUPER_ADMIN_PASSWORD = "rotated";
  assert.equal((await get("/platform/overview", ops)).status, 401);
  process.env.SUPER_ADMIN_PASSWORD = "operator-secret";
  // The address cannot be taken by a tenant account either.
  assert.equal((await post("/auth/signup", { bodyName: "Evil", name: "E", email: "ops@platform.example", password: "password1" })).status, 400);
});

test("only an operator reaches the console", async () => {
  tenant = await signup("Tenant Cert", "boss@tenant.example");

  assert.equal((await get("/platform/overview")).status, 401);
  assert.equal((await get("/platform/overview", tenant)).status, 403);
  assert.equal((await get("/platform/bodies", tenant)).status, 403);
  assert.equal((await get("/auth/me", tenant).then((r) => r.json())).superAdmin, false);

  const o = await (await get("/platform/overview", ops)).json();
  assert.equal(o.totals.bodies, 1);
  assert.equal(o.activity.length, 30);
  assert.equal(o.cyclesByMonth.length, 12);

  const list = await (await get("/platform/bodies?q=tenant", ops)).json();
  assert.deepEqual(list.map((b) => b.slug), ["tenant-cert"]);
  assert.equal(list[0].spark.length, 14);
});

test("suspension signs everyone out and refuses login until reactivated", async () => {
  const { id } = await db.certificationBody.findUniqueOrThrow({ where: { slug: "tenant-cert" } });

  assert.equal((await post(`/platform/bodies/${id}/suspend`, { reason: "" }, ops)).status, 400);
  assert.equal((await post(`/platform/bodies/${id}/suspend`, { reason: "Unpaid" }, ops)).status, 204);

  assert.equal((await get("/auth/me", tenant)).status, 401);
  const login = await post("/auth/login", { email: "boss@tenant.example", password: "password1" });
  assert.equal(login.status, 401);
  assert.match((await login.json()).message, /suspended/);

  const user = await db.user.findUniqueOrThrow({ where: { email: "boss@tenant.example" } });
  assert.equal((await post(`/platform/users/${user.id}/impersonate`, {}, ops)).status, 400);

  assert.equal((await post(`/platform/bodies/${id}/reactivate`, {}, ops)).status, 204);
  assert.equal((await post("/auth/login", { email: "boss@tenant.example", password: "password1" })).status, 200);

  const trail = await db.auditLog.findMany({ where: { bodyId: id, action: { startsWith: "Platform:" } } });
  assert.equal(trail.length, 2);
});

test("an operator can sign in as a tenant user", async () => {
  const user = await db.user.findUniqueOrThrow({ where: { email: "boss@tenant.example" } });
  const res = await post(`/platform/users/${user.id}/impersonate`, {}, ops);
  assert.equal(res.status, 200);
  const me = await (await get("/auth/me", cookieOf(res))).json();
  assert.equal(me.email, "boss@tenant.example");

});
