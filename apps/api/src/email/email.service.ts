import { Injectable } from "@nestjs/common";
import { Resend } from "resend";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * Sending, with an outbox.
 *
 * The EmailMessage row is written BEFORE the transport is called and updated
 * after, so a crash or a provider timeout still leaves evidence of what was
 * attempted. A certification body has to be able to answer "what did you send
 * the client, and when" — losing that to a failed API call is not acceptable.
 *
 * With no RESEND_API_KEY the row is still written and simply stays PENDING, so
 * the app runs, and the outbox shows exactly what would have gone out.
 *
 * Multi-tenant: every body sends through the platform's one verified address
 * (EMAIL_FROM), under its own display name, with replies going to the body's
 * own inbox (Settings → Certification body → email). Nothing says "IINONE"
 * to a body's client.
 */

export type SendArgs = {
  to: string;
  cc?: string;
  invoiceId?: string;
  kind: "INVOICE" | "REMINDER" | "RECEIPT" | "CREDIT_NOTE" | "APPOINTMENT" | "AUTH" | "AUDIT_REMINDER" | "AUDIT_PLAN" | "CASE" | "CERTIFICATE_EXPIRED" | "HANDOFF";
  message: { subject: string; bodyHtml: string };
  attachment?: { filename: string; content: Buffer };
};

/** `"Acme Cert" <mail@platform>`; quotes and angle brackets stripped so a name cannot forge the address. */
export const fromHeader = (name: string, address: string) => {
  const clean = name.replace(/["<>\r\n\\]/g, "").trim();
  return clean ? `"${clean}" <${address}>` : address;
};

export type SendResult = { id: string; status: "SENT" | "PENDING" | "FAILED"; error?: string };

@Injectable()
export class EmailService {
  constructor(private readonly prisma: PrismaService) {}

  async send(bodyId: string, { to, cc = "", invoiceId, kind, message, attachment }: SendArgs): Promise<SendResult> {
    const db = this.prisma.scoped(bodyId);
    const body = await this.prisma.certificationBody.findUniqueOrThrow({
      where: { id: bodyId },
      select: { tradingName: true, legalName: true, email: true },
    });
    const key = process.env.RESEND_API_KEY;
    const row = await db.emailMessage.create({
      data: {
        invoiceId: invoiceId ?? null,
        to,
        cc,
        kind,
        subject: message.subject,
        bodyHtml: message.bodyHtml,
        provider: key ? "resend" : "",
      },
    });
    const mark = (data: Record<string, unknown>) => db.emailMessage.update({ where: { id: row.id }, data });

    if (!to) {
      const error = "No email address on file for this recipient.";
      await mark({ status: "FAILED", error });
      return { id: row.id, status: "FAILED", error };
    }
    if (!key) {
      await mark({ error: "No transport configured (RESEND_API_KEY unset). Recorded, not sent." });
      return { id: row.id, status: "PENDING" };
    }

    try {
      const { data, error } = await new Resend(key).emails.send({
        from: fromHeader(body.tradingName || body.legalName, process.env.EMAIL_FROM || process.env.INVOICE_FROM_EMAIL || "no-reply@example.invalid"),
        ...(body.email ? { replyTo: body.email } : {}),
        to: [to],
        ...(cc ? { cc: cc.split(",").map((s) => s.trim()).filter(Boolean) } : {}),
        subject: message.subject,
        html: message.bodyHtml,
        ...(attachment ? { attachments: [attachment] } : {}),
      });
      if (error) throw new Error(error.message);
      await mark({ status: "SENT", sentAt: new Date(), externalId: data?.id ?? "" });
      return { id: row.id, status: "SENT" };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await mark({ status: "FAILED", error });
      return { id: row.id, status: "FAILED", error };
    }
  }
}
