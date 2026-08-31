import { manual } from "./manual.ts";
import { stripe } from "./stripe.ts";
import type { Provider } from "./provider.ts";

export * from "./provider.ts";

const REGISTRY: Record<string, Provider> = { manual, stripe };

/**
 * Falls back to `manual` rather than throwing when the configured provider is
 * unknown or half-configured. A misspelt env var should leave billing working
 * with a local pay page, not take the whole app down.
 */
export function provider(key = process.env.PAYMENT_PROVIDER ?? "manual"): Provider {
  const chosen = REGISTRY[key];
  return chosen?.ready() ? chosen : manual;
}

export const providerByKey = (key: string): Provider | undefined => REGISTRY[key];
