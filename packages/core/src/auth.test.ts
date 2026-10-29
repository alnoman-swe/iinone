import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, hashToken, isLive, mintToken, tokenExpiry, verifyPassword } from "./auth.ts";

test("password round trip", async () => {
  const h = await hashPassword("correct horse");
  assert.ok(await verifyPassword("correct horse", h));
  assert.equal(await verifyPassword("wrong", h), false);
  assert.equal(await verifyPassword("anything", null), false);
  assert.equal(await verifyPassword("anything", "garbage"), false);
});

test("tokens are opaque and hash deterministically", () => {
  const { token, hash } = mintToken();
  assert.equal(hashToken(token), hash);
  assert.notEqual(mintToken().token, token);
});

test("expiry", () => {
  const now = new Date("2026-09-12T00:00:00Z");
  assert.equal(isLive({ expiresAt: tokenExpiry("INVITE", now), usedAt: null }, now), true);
  assert.equal(isLive({ expiresAt: now, usedAt: null }, now), false);
  assert.equal(isLive({ expiresAt: tokenExpiry("RESET", now), usedAt: now }, now), false);
});
