import test from "node:test";
import assert from "node:assert/strict";

import { manual } from "./manual.ts";
import { stripe } from "./stripe.ts";
import { provider } from "./index.ts";
import { mintToken } from "./provider.ts";

const args = {
  invoiceId: "inv1",
  amount: 1200,
  currency: "USD",
  reference: "IINONE/INV/2026/0001",
  returnUrl: "https://x.test/pay/tok",
};

test("the manual adapter is always ready and hosts its own pay page", async () => {
  assert.equal(manual.ready(), true);
  const intent = await manual.createIntent(args);
  assert.match(intent.externalId, /^man_[0-9a-f]{24}$/);
  assert.equal(intent.redirectUrl, undefined, "no redirect: this app renders the page");
});

test("each intent gets its own id", async () => {
  const ids = await Promise.all([manual.createIntent(args), manual.createIntent(args)]);
  assert.notEqual(ids[0].externalId, ids[1].externalId);
});

test("a well-formed webhook parses", () => {
  const out = manual.verifyWebhook(JSON.stringify({ externalId: "man_x", amount: 1200 }), null);
  assert.deepEqual(out, { externalId: "man_x", status: "SUCCEEDED", amount: 1200 });
});

test("a failure event is carried through rather than assumed successful", () => {
  const out = manual.verifyWebhook(
    JSON.stringify({ externalId: "man_x", amount: 1200, status: "FAILED" }),
    null,
  );
  assert.equal(out?.status, "FAILED");
});

test("garbage returns null and never throws", () => {
  // A throw here becomes a 500, and a provider will retry a hostile request
  // for days. Refusing quietly is the whole contract.
  for (const body of ["", "not json", "{}", '{"externalId":""}', '{"externalId":"x"}', "null", "[]"]) {
    assert.doesNotThrow(() => manual.verifyWebhook(body, null));
    assert.equal(manual.verifyWebhook(body, null), null, `accepted: ${body}`);
  }
});

test("a non-numeric amount is refused", () => {
  assert.equal(manual.verifyWebhook('{"externalId":"x","amount":"1200"}', null), null);
});

test("the stripe stub is not ready and refuses webhooks rather than throwing", () => {
  const saved = [process.env.STRIPE_SECRET_KEY, process.env.STRIPE_WEBHOOK_SECRET];
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;

  assert.equal(stripe.ready(), false);
  assert.equal(stripe.verifyWebhook("{}", "sig"), null);

  if (saved[0]) process.env.STRIPE_SECRET_KEY = saved[0];
  if (saved[1]) process.env.STRIPE_WEBHOOK_SECRET = saved[1];
});

test("a half-configured provider falls back to manual instead of breaking billing", () => {
  assert.equal(provider("stripe").key, "manual");
  assert.equal(provider("nonsense").key, "manual");
  assert.equal(provider("manual").key, "manual");
});

test("pay tokens are long, URL-safe and unique", async () => {
  const a = await mintToken();
  const b = await mintToken();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
});
