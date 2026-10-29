import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { prisma } from "@/lib/db";
import { totals } from "@iinone/core/invoice";
import { sessionActor } from "@/lib/session";
import { isStaff, ownsCycle } from "@/lib/portal";
import { getIssuer } from "@/lib/settings-server";
import { InvoiceDoc } from "@/lib/pdf/InvoiceDoc";

/**
 * Streams the invoice as a PDF. Route handlers are uncached by default, which
 * is what we want: the file must reflect the row at the moment it is fetched,
 * not whenever it was last built.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/cycles/[id]/invoices/[invoiceId]/pdf">,
) {
  // Staff, or the client who owns the cycle — and only for an issued document,
  // since a draft is the body's own working. Refused with a status, not a throw.
  const actor = await sessionActor();
  if (!actor) return new Response("Sign in first", { status: 401 });

  const { id, invoiceId } = await ctx.params;

  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      lines: { orderBy: { order: "asc" } },
      payments: { orderBy: { receivedAt: "asc" } },
      cycle: { include: { organization: true } },
    },
  });
  if (!invoice || invoice.cycleId !== id) {
    return new Response("Not found", { status: 404 });
  }
  if (!isStaff(actor.roles) && (!ownsCycle(actor, invoice.cycle) || invoice.status === "DRAFT"))
    return new Response("Not permitted", { status: 403 });

  const org = invoice.cycle.organization;
  const pdf = await renderToBuffer(
    createElement(InvoiceDoc, {
      issuer: await getIssuer(),
      invoice: {
        number: invoice.number,
        kind: invoice.kind,
        title: invoice.title,
        notes: invoice.notes,
        currency: invoice.currency,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        lines: invoice.lines,
        payments: invoice.payments,
        organization: {
          name: org.name,
          address: org.address,
          country: org.country,
          contactName: org.contactName,
        },
        cycleReference: invoice.cycle.reference,
        scopeStatement: invoice.cycle.scopeStatement,
      },
      totals: totals(invoice.lines, invoice.payments, invoice.fxRate),
    }) as never,
  );

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${(invoice.number ?? "draft").replace(/\//g, "-")}.pdf"`,
    },
  });
}
