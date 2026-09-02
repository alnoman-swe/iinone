import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { prisma } from "@/lib/db";
import { totals } from "@/lib/invoice";
import { requireStaff } from "@/lib/portal-server";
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
  // `requireStaff` throws, which is right for a server action but wrong here:
  // an unauthorised fetch should be refused with a status, not a stack trace.
  try {
    await requireStaff();
  } catch {
    return new Response("Not permitted", { status: 403 });
  }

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
