import { test } from "node:test";
import assert from "node:assert/strict";

import {
  canEditSettings,
  canSignOffTables,
  canViewSettings,
  declarationBlocks,
  deleteBlockedBy,
} from "./settings-access.ts";

test("only an administrator edits identity, billing and the fee book", () => {
  assert.equal(canEditSettings(["ADMIN"]), true);
  assert.equal(canEditSettings(["SCHEME_MANAGER"]), false);
  assert.equal(canEditSettings(["AUDITOR", "SALES"]), false);
});

test("the scheme manager signs tables off, because they hold the standards", () => {
  assert.equal(canSignOffTables(["SCHEME_MANAGER"]), true);
  assert.equal(canSignOffTables(["ADMIN"]), true);
  assert.equal(canSignOffTables(["AUDITOR"]), false);
});

test("staff read settings, clients never do", () => {
  assert.equal(canViewSettings(["AUDITOR"]), true);
  assert.equal(canViewSettings(["CLIENT"]), false);
});

test("a person in the audit trail cannot be deleted", () => {
  const none = { ownedCycles: 0, teamRoles: 0, reviews: 0, approvedAprs: 0 };
  assert.equal(deleteBlockedBy(none), null);
  assert.match(deleteBlockedBy({ ...none, reviews: 2 }) ?? "", /2 review\(s\)/);
  assert.match(deleteBlockedBy({ ...none, teamRoles: 1 }) ?? "", /Remove their roles/);
});

test("a declaration bars the person until the cooling-off period lapses", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const decls = [
    { organizationId: "acme", expiresAt: new Date("2027-01-01T00:00:00Z") },
    { organizationId: "lapsed", expiresAt: new Date("2026-01-01T00:00:00Z") },
    { organizationId: "forever", expiresAt: null },
  ];

  assert.equal(declarationBlocks(decls, "acme", now), true);
  assert.equal(declarationBlocks(decls, "lapsed", now), false);
  assert.equal(declarationBlocks(decls, "forever", now), true);
  assert.equal(declarationBlocks(decls, "unrelated", now), false);
});
