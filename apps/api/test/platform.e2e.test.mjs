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

test("only an operator reaches the console", async () => {
  ops = await signup("Platform HQ", "ops@platform.example");
  // An operator account exists first; then it is named in the environment.
  process.env.SUPER_ADMIN_EMAILS = "ops@platform.example";
  tenant = await signup("Tenant Cert", "boss@tenant.example");

  assert.equal((await get("/platform/overview")).status, 401);
  assert.equal((await get("/platform/overview", tenant)).status, 403);
  assert.equal((await get("/platform/bodies", tenant)).status, 403);
  assert.equal((await get("/auth/me", tenant).then((r) => r.json())).superAdmin, false);

  const o = await (await get("/platform/overview", ops)).json();
  assert.equal(o.totals.bodies, 2);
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

test("an operator can sign in as a tenant user, never as another operator", async () => {
  const user = await db.user.findUniqueOrThrow({ where: { email: "boss@tenant.example" } });
  const res = await post(`/platform/users/${user.id}/impersonate`, {}, ops);
  assert.equal(res.status, 200);
  const me = await (await get("/auth/me", cookieOf(res))).json();
  assert.equal(me.email, "boss@tenant.example");

  const opsUser = await db.user.findUniqueOrThrow({ where: { email: "ops@platform.example" } });
  assert.equal((await post(`/platform/users/${opsUser.id}/impersonate`, {}, ops)).status, 400);
});
