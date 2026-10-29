import { prisma, withBody } from "@/lib/db";
import { bodyBySlug } from "@/lib/public-server";
import { totals } from "@iinone/core/invoice";
import { getIssuer } from "@/lib/settings-server";
import { Letterhead } from "@/components/Letterhead";
import { PayButton } from "@/components/PayButton";
import { Callout, fmtDate, fmtMoneyExact } from "@/components/ui";

export const metadata = { title: "Pay invoice" };

/**
 * The one route in this application reachable without the staff cookie.
 *
 * Authorisation is the token itself: 32 bytes from crypto.randomBytes, carried
 * in the URL. That is capability security, not authentication — appropriate for
 * a payment link a client is emailed, and appropriate for nothing else. The
 * page therefore exposes exactly one invoice: no cycle, no findings, no other
 * client, no navigation out.
 *
 * Intents expire after 30 days, and a settled or expired token renders a dead
 * page rather than a payable one.
 */
export default async function PayPage({ params }: PageProps<"/[body]/pay/[token]">) {
  const { body: bodySlug, token } = await params;
  const body = await bodyBySlug(bodySlug);

  return withBody(body.id, async () => {
  const issuer = await getIssuer();
  const intent = await prisma.paymentIntent.findUnique({
    where: { token },
    include: {
      invoice: {
        include: {
          lines: { orderBy: { order: "asc" } },
          payments: true,
          cycle: { include: { organization: true } },
        },
      },
    },
  });

  if (!intent) {
    return (
      <Callout tone="warn" title="This payment link is not valid">
        Please check the link in your email, or contact us for a new one.
      </Callout>
    );
  }

  const { invoice } = intent;
  const t = totals(invoice.lines, invoice.payments, invoice.fxRate);
  const expired = Boolean(intent.expiresAt && intent.expiresAt < new Date());
  const settled = intent.status === "SUCCEEDED" || t.balance <= 0.005;

  return (
    <div className="space-y-4">
      <div className="panel px-8 py-8">
        <div className="border-b-2 border-ink pb-4">
          <Letterhead issuer={issuer} />
        </div>

        <div className="mt-6">
          <p className="eyebrow">Invoice</p>
          <p className="num mt-1 text-sm">{invoice.number}</p>
          <p className="mt-4 text-sm text-muted">{invoice.cycle.organization.name}</p>
          <p className="text-sm text-muted">{invoice.title}</p>
        </div>

        <dl className="mt-6 space-y-1.5 text-sm">
          <div className="flex justify-between border-b border-outline-variant pb-1.5">
            <dt className="text-muted">Invoice total</dt>
            <dd className="num">{fmtMoneyExact(t.total, invoice.currency)}</dd>
          </div>
          {t.paid > 0 && (
            <div className="flex justify-between border-b border-outline-variant pb-1.5">
              <dt className="text-muted">Already paid</dt>
              <dd className="num">{fmtMoneyExact(t.paid, invoice.currency)}</dd>
            </div>
          )}
          <div className="flex justify-between pt-1 text-base font-semibold">
            <dt>Amount due</dt>
            <dd className="num">{fmtMoneyExact(t.balance, invoice.currency)}</dd>
          </div>
          <p className="stamp pt-1">Due {fmtDate(invoice.dueDate)}</p>
        </dl>

        <div className="mt-7">
          {settled ? (
            <Callout tone="success" title="This invoice has been paid">
              Thank you. Nothing further is outstanding.
            </Callout>
          ) : expired ? (
            <Callout tone="warn" title="This payment link has expired">
              Please contact us and we will send you a fresh one.
            </Callout>
          ) : (
            <PayButton
              token={token}
              label={`Pay ${fmtMoneyExact(t.balance, invoice.currency)}`}
              demo={intent.provider === "manual"}
            />
          )}
        </div>

        {!settled && !expired && issuer.remitTo && (
          <div className="mt-6 border-t border-outline-variant pt-4">
            <div className="eyebrow mb-1.5">Or pay by transfer</div>
            <p className="whitespace-pre-line text-sm leading-relaxed">{issuer.remitTo}</p>
            <p className="help mt-1">Please quote {invoice.number} with your remittance.</p>
          </div>
        )}
      </div>
    </div>
  );
  });
}
