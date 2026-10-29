import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCOPE, scopeArgs, tenantWhere } from "./tenant.ts";

test("every model in the schema is scoped or explicitly exempt", () => {
  const schema = readFileSync(new URL("../../../apps/api/prisma/schema.prisma", import.meta.url), "utf8");
  const models = [...schema.matchAll(/^model (\w+)/gm)].map((m) => m[1]);
  for (const m of models) assert.ok(m in SCOPE, `${m} missing from SCOPE`);
  for (const m of Object.keys(SCOPE)) assert.ok(models.includes(m), `${m} no longer in the schema`);
});

test("predicates: root, two-hop child, body itself", () => {
  assert.deepEqual(tenantWhere("Organization", "b1"), { bodyId: "b1" });
  assert.deepEqual(tenantWhere("Finding", "b1"), { auditEvent: { cycle: { bodyId: "b1" } } });
  assert.deepEqual(tenantWhere("CertificationBody", "b1"), { id: "b1" });
});

test("scopeArgs merges into where and injects bodyId on create", () => {
  assert.deepEqual(scopeArgs("Finding", "findUnique", { where: { id: "f1" } }, "b1"), {
    where: { id: "f1", AND: [{ auditEvent: { cycle: { bodyId: "b1" } } }] },
  });
  assert.deepEqual(
    scopeArgs("Finding", "findMany", { where: { AND: { status: "OPEN" } } }, "b1"),
    { where: { AND: [{ status: "OPEN" }, { auditEvent: { cycle: { bodyId: "b1" } } }] } },
  );
  assert.deepEqual(scopeArgs("Organization", "create", { data: { name: "x" } }, "b1"), {
    data: { name: "x", bodyId: "b1" },
  });
  // A child has no bodyId column: its parent chain carries the tenant.
  assert.deepEqual(scopeArgs("Site", "create", { data: { name: "x" } }, "b1"), { data: { name: "x" } });
  assert.deepEqual(scopeArgs("Organization", "createMany", { data: [{ name: "x" }] }, "b1"), {
    data: [{ name: "x", bodyId: "b1" }],
  });
  assert.deepEqual(
    scopeArgs("Organization", "upsert", { where: { id: "o" }, create: { name: "x" }, update: {} }, "b1"),
    { where: { id: "o", AND: [{ bodyId: "b1" }] }, create: { name: "x", bodyId: "b1" }, update: {} },
  );
  assert.throws(() => scopeArgs("Session", "findMany", {}, "b1"), /not tenant-scoped/);
});
