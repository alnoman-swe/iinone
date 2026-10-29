import type { IntentArgs, Provider, WebhookResult } from "./provider.ts";

/**
 * Stripe, deliberately unimplemented.
 *
 * The shape is correct and the call sites are already written against it, so
 * turning this on is: `npm i stripe`, fill the two bodies below, set the env
 * vars. Nothing outside this file changes.
 *
 * The two bodies are:
 *
 *   createIntent   -> stripe.checkout.sessions.create({ mode: "payment", ... })
 *                     return { externalId: session.id, redirectUrl: session.url }
 *
 *   verifyWebhook  -> stripe.webhooks.constructEvent(rawBody, signature,
 *                       process.env.STRIPE_WEBHOOK_SECRET)
 *                     map checkout.session.completed -> SUCCEEDED
 *
 * `verifyWebhook` MUST keep returning null rather than throwing on a bad
 * signature: a throw becomes a 500 and Stripe retries a hostile request for
 * days.
 */
const notConfigured = () =>
  new Error(
    "The Stripe adapter is a stub. Set PAYMENT_PROVIDER=manual, or implement " +
      "packages/core/src/payments/stripe.ts and set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.",
  );

export const stripe: Provider = {
  key: "stripe",

  ready: () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),

  async createIntent(_args: IntentArgs) {
    throw notConfigured();
  },

  verifyWebhook(_rawBody: string, _signature: string | null): WebhookResult | null {
    return null;
  },
};
