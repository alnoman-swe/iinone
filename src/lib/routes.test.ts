import { test } from "node:test";
import assert from "node:assert/strict";

import { portalPaths, registerPaths } from "./routes.ts";

/**
 * The bug these guard against: each surface revalidating only its own routes,
 * so a client answers a finding and the register still shows it open.
 */
test("a cycle write reaches both surfaces", () => {
  const paths = [...registerPaths("c1"), ...portalPaths("c1")];
  assert.ok(paths.some((p) => p.startsWith("/cycles/")), "register cycle route missing");
  assert.ok(paths.some((p) => p.startsWith("/portal/")), "portal cycle route missing");
});

test("both surfaces' index routes are covered", () => {
  assert.ok(registerPaths("c1").includes("/findings"));
  assert.ok(registerPaths("c1").includes("/invoices"));
  assert.ok(portalPaths("c1").includes("/portal"));
});

test("cycle-scoped paths carry the cycle id", () => {
  assert.ok(registerPaths("abc").includes("/cycles/abc"));
  assert.ok(portalPaths("abc").includes("/portal/abc"));
});
