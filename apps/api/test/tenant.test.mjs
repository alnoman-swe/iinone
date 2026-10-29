import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";

/**
 * The tenant boundary, against a real database. The unit test proves the
 * predicate is built right; this proves Prisma honours it on the operations
 * the app actually uses — a foreign id is invisible, immutable, and a create
 * lands where the scope says.
 */
// A throwaway Postgres schema beside the dev data, dropped afterwards.
const schema = `test_${process.pid}`;
const base = process.env.DATABASE_URL;
process.env.DATABASE_URL = `${base}${base.includes("?") ? "&" : "?"}schema=${schema}`;
execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

const { prisma, rawPrisma, withBody } = await import("../dist/seed/db.js");

let a = "";
let b = "";
let orgB = "";

before(async () => {
  a = (await rawPrisma.certificationBody.create({ data: { slug: "a" } })).id;
  b = (await rawPrisma.certificationBody.create({ data: { slug: "b" } })).id;
  orgB = (
    await withBody(b, () => prisma.organization.create({ data: { name: "B Co", country: "X" } }))
  ).id;
});

after(async () => {
  await rawPrisma.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await rawPrisma.$disconnect();
});

test("a create lands in the active tenant", async () => {
  const row = await rawPrisma.organization.findUniqueOrThrow({ where: { id: orgB } });
  assert.equal(row.bodyId, b);
});

test("a foreign id is invisible and immutable", async () => {
  await withBody(a, async () => {
    assert.equal(await prisma.organization.findUnique({ where: { id: orgB } }), null);
    await assert.rejects(prisma.organization.update({ where: { id: orgB }, data: { name: "pwned" } }));
    await assert.rejects(prisma.organization.delete({ where: { id: orgB } }));
    assert.equal(await prisma.organization.count(), 0);
  });
  assert.equal((await rawPrisma.organization.findUniqueOrThrow({ where: { id: orgB } })).name, "B Co");
});

test("children are scoped through their parent chain", async () => {
  const site = await withBody(b, () =>
    prisma.site.create({ data: { organizationId: orgB, name: "Plant", employees: 10 } }),
  );
  await withBody(a, async () => {
    assert.equal(await prisma.site.findUnique({ where: { id: site.id } }), null);
    assert.equal(await prisma.site.count(), 0);
  });
  await withBody(b, async () => {
    assert.equal((await prisma.site.findUniqueOrThrow({ where: { id: site.id } })).name, "Plant");
  });
});

test("the body row itself is the tenant's own", async () => {
  await withBody(a, async () => {
    assert.equal((await prisma.certificationBody.findFirstOrThrow()).slug, "a");
    assert.equal(await prisma.certificationBody.count(), 1);
  });
});

test("no tenant throws rather than widening", async () => {
  await assert.rejects(prisma.organization.findMany(), /No tenant/);
});
