import { test } from "node:test";
import assert from "node:assert/strict";

import { chipHref, clearHref, isClear, one } from "./filters.ts";

test("a repeated key reads as its first value", () => {
  assert.equal(one({ state: ["LEAD", "APR"] }, "state"), "LEAD");
  assert.equal(one({ state: "LEAD" }, "state"), "LEAD");
  assert.equal(one({}, "state"), "");
});

test("a chip sets its filter", () => {
  assert.equal(chipHref("/register", {}, "state", "APR"), "/register?state=APR");
});

test("a chip already on is its own undo", () => {
  assert.equal(chipHref("/register", { state: "APR" }, "state", "APR"), "/register");
});

test("switching value within a facet replaces rather than accumulates", () => {
  assert.equal(
    chipHref("/register", { state: "LEAD" }, "state", "APR"),
    "/register?state=APR",
  );
});

test("other facets survive being filtered on", () => {
  const href = chipHref("/register", { owner: "u1", state: "LEAD" }, "state", "APR");
  const qs = new URL(href, "http://x").searchParams;
  assert.equal(qs.get("owner"), "u1");
  assert.equal(qs.get("state"), "APR");
});

test("empty params never reach the URL", () => {
  assert.equal(chipHref("/register", { owner: "", state: undefined }, "state", "APR"), "/register?state=APR");
});

test("values needing encoding are encoded", () => {
  const href = chipHref("/clients", {}, "sector", "Food & drink");
  assert.equal(new URL(href, "http://x").searchParams.get("sector"), "Food & drink");
});

test("clear drops the facets and keeps everything else", () => {
  assert.equal(
    clearHref("/register", { state: "APR", owner: "u1", q: "acme" }, ["state", "owner"]),
    "/register?q=acme",
  );
  assert.equal(clearHref("/register", { state: "APR" }, ["state"]), "/register");
});

test("clear is lit only when no facet is set", () => {
  assert.equal(isClear({}, ["state", "owner"]), true);
  assert.equal(isClear({ q: "acme" }, ["state", "owner"]), true);
  assert.equal(isClear({ state: "APR" }, ["state", "owner"]), false);
});
