import { test } from "node:test";
import assert from "node:assert/strict";

import { appointmentUrl, bookingUrl, enquiryUrl, portalPaths, registerPaths, payUrl } from "./routes.ts";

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

/*
  Public links live in other people's inboxes and on other people's websites.
  Getting one wrong is not a 404 the team will see — it is an enquiry that never
  arrives, so the shapes are pinned here.
*/
test("public links are absolute, carry the body's slug and their token", () => {
  assert.match(bookingUrl("grs", "discovery-call"), /^https?:\/\/.+\/grs\/book\/discovery-call$/);
  assert.match(appointmentUrl("grs", "abc123"), /^https?:\/\/.+\/grs\/appointment\/abc123$/);
  assert.match(payUrl("grs", "tok"), /^https?:\/\/.+\/grs\/pay\/tok$/);
});

test("the enquiry link tags its source and escapes it", () => {
  assert.ok(enquiryUrl("grs").endsWith("/grs/enquire"));
  assert.ok(enquiryUrl("grs", "email signature").endsWith("/grs/enquire?src=email%20signature"));
});
