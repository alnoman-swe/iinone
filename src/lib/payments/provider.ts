/**
 * The gateway boundary.
 *
 * One interface, two adapters. `manual` works today with no secrets and is what
 * the tests exercise; `stripe` is a real file with the right shape and a single
 * guard explaining what it needs. Swapping one for the other is an env var, and
 * nothing outside this directory knows which is in use.
 */

export type IntentArgs = {
  invoiceId: string;
  /** Minor units are the provider convention; we hold major units everywhere else. */
  amount: number;
  currency: string;
  reference: string;
  returnUrl: string;
};

export type CreatedIntent = {
  externalId: string;
  /** Where to send the payer. Undefined means this app hosts the page itself. */
  redirectUrl?: string;
};

export type WebhookResult = {
  externalId: string;
  status: "SUCCEEDED" | "FAILED";
  amount: number;
};

export type Provider = {
  key: string;
  /** Whether this adapter has what it needs to run. */
  ready(): boolean;
  createIntent(args: IntentArgs): Promise<CreatedIntent>;
  /**
   * Parse and authenticate a webhook body. Returns null for anything it cannot
   * vouch for — malformed, unsigned, or an event we do not care about. Never
   * throws, because a throw here becomes a 500 and the provider retries forever.
   */
  verifyWebhook(rawBody: string, signature: string | null): WebhookResult | null;
};

/** 32 bytes of entropy, URL-safe. The unguessable half of /pay/[token]. */
export async function mintToken(): Promise<string> {
  const { randomBytes } = await import("node:crypto");
  return randomBytes(32).toString("base64url");
}
