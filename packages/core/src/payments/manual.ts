import type { IntentArgs, Provider, WebhookResult } from "./provider.ts";

/**
 * The adapter that works without an account anywhere.
 *
 * The pay page is served by this app: `createIntent` mints a local id and no
 * redirect, so /pay/[token] renders our own page and its button settles the
 * intent through the same webhook path a real provider would use. The whole
 * flow — link, page, settlement, idempotent replay — is therefore exercised
 * end to end in development, and swapping in Stripe changes one env var rather
 * than the shape of anything.
 */
export const manual: Provider = {
  key: "manual",

  // Unsigned and moves no money: anyone holding a link could mark an invoice
  // paid. Never live in production; there an invoice simply carries no pay link.
  ready: () => process.env.NODE_ENV !== "production",

  async createIntent(_args: IntentArgs) {
    const { randomBytes } = await import("node:crypto");
    return { externalId: `man_${randomBytes(12).toString("hex")}` };
  },

  verifyWebhook(rawBody: string): WebhookResult | null {
    try {
      const body = JSON.parse(rawBody) as Record<string, unknown>;
      const externalId = typeof body.externalId === "string" ? body.externalId : "";
      const amount = typeof body.amount === "number" ? body.amount : NaN;
      const status = body.status === "FAILED" ? "FAILED" : "SUCCEEDED";

      if (!externalId || !Number.isFinite(amount)) return null;
      return { externalId, status, amount };
    } catch {
      // Malformed JSON is not an exception, it is an unauthenticated caller.
      return null;
    }
  },
};
