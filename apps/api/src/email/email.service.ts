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
 */

export type SendArgs = {
  to: string;
  cc?: string;
  invoiceId?: string;
  kind: "INVOICE" | "REMINDER" | "RECEIPT" | "CREDIT_NOTE" | "APPOINTMENT" | "AUTH" | "AUDIT_REMINDER";
  message: { subject: string; bodyHtml: string };
  attachment?: { filename: string; content: Buffer };
};

export type SendResult = { id: string; status: "SENT" | "PENDING" | "FAILED"; error?: string };

@Injectable()
export class EmailService {
  constructor(private readonly prisma: PrismaService) {}

  async send(bodyId: string, { to, cc = "", invoiceId, kind, message, attachment }: SendArgs): Promise<SendResult> {
    const db = this.prisma.scoped(bodyId);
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
        from: process.env.INVOICE_FROM_EMAIL ?? "billing@example.invalid",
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
