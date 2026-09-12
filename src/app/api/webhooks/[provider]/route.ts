import { providerByKey } from "@/lib/payments";
import { rawPrisma, withBody } from "@/lib/db";
import { settleIntent, emailReceipt } from "@/app/invoice-actions";

/**
 * Payment settlement from a provider.
 *
 * Two rules this endpoint lives by:
 *
 *  - Anything it cannot authenticate gets a 400 and no side effect. Verification
 *    is the adapter's job and it returns null rather than throwing, because a
 *    500 makes a provider retry a hostile request for days.
 *
 *  - A replayed delivery must be harmless. `settleIntent` does its status check
 *    and its write in one transaction, so the second delivery creates no second
 *    payment. Double-crediting an invoice means a refund conversation with a
 *    client, so this is the guard worth being careful about.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/webhooks/[provider]">) {
  const { provider: key } = await ctx.params;

  const adapter = providerByKey(key);
  if (!adapter) return new Response("Unknown provider", { status: 404 });

  const rawBody = await request.text();
  const signature =
    request.headers.get("stripe-signature") ?? request.headers.get("x-signature");

  const event = adapter.verifyWebhook(rawBody, signature);
  if (!event) return new Response("Rejected", { status: 400 });

  if (event.status !== "SUCCEEDED") return new Response("Acknowledged", { status: 200 });

  // No session here: the intent says which certification body is being paid.
  const intent = await rawPrisma.paymentIntent.findFirst({
    where: { externalId: event.externalId },
    select: { invoice: { select: { bodyId: true } } },
  });
  if (!intent) return new Response("Unknown intent", { status: 404 });

  return withBody(intent.invoice.bodyId, async () => {
    const result = await settleIntent(event.externalId, event.amount);
    if ("error" in result) return new Response(result.error, { status: 422 });

    // A receipt is a courtesy; failing to send one must not make the provider
    // think the settlement failed and retry it.
    if (!result.already && result.invoiceId) {
      try {
        await emailReceipt(result.invoiceId, event.amount);
      } catch {
        /* recorded in the outbox as FAILED; the money is already banked */
      }
    }

    return new Response("Settled", { status: 200 });
  });
}
