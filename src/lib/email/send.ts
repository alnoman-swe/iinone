import { Resend } from "resend";
import { prisma } from "../db.ts";
import type { Rendered } from "./render.ts";

/**
 * Sending, with an outbox.
 *
 * The EmailMessage row is written BEFORE the transport is called and updated
 * after, so a crash or a provider timeout still leaves evidence of what was
 * attempted. A certification body has to be able to answer "what did you send
 * the client, and when" — losing that to a failed API call is not acceptable.
 *
 * With no RESEND_API_KEY the row is still written and simply stays PENDING.
 * The app therefore runs, and the outbox screen shows exactly what would have
 * gone out, on an empty .env.
 */

const FROM = process.env.INVOICE_FROM_EMAIL ?? "billing@example.invalid";

export type SendArgs = {
  to: string;
  cc?: string;
  invoiceId?: string;
  kind: "INVOICE" | "REMINDER" | "RECEIPT" | "CREDIT_NOTE" | "APPOINTMENT" | "AUTH";
  message: Rendered;
  attachment?: { filename: string; content: Buffer };
};

export type SendResult = { id: string; status: "SENT" | "PENDING" | "FAILED"; error?: string };

export async function sendEmail({
  to,
  cc = "",
  invoiceId,
  kind,
  message,
  attachment,
}: SendArgs): Promise<SendResult> {
  const row = await prisma.emailMessage.create({
    data: {
      invoiceId: invoiceId ?? null,
      to,
      cc,
      kind,
      subject: message.subject,
      bodyHtml: message.bodyHtml,
      provider: process.env.RESEND_API_KEY ? "resend" : "",
    },
  });

  if (!to) {
    const error = "No email address on file for this recipient.";
    await prisma.emailMessage.update({ where: { id: row.id }, data: { status: "FAILED", error } });
    return { id: row.id, status: "FAILED", error };
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    await prisma.emailMessage.update({
      where: { id: row.id },
      data: { error: "No transport configured (RESEND_API_KEY unset). Recorded, not sent." },
    });
    return { id: row.id, status: "PENDING" };
  }

  try {
    const { data, error } = await new Resend(key).emails.send({
      from: FROM,
      to: [to],
      ...(cc ? { cc: cc.split(",").map((s) => s.trim()).filter(Boolean) } : {}),
      subject: message.subject,
      html: message.bodyHtml,
      ...(attachment
        ? { attachments: [{ filename: attachment.filename, content: attachment.content }] }
        : {}),
    });

    if (error) throw new Error(error.message);

    await prisma.emailMessage.update({
      where: { id: row.id },
      data: { status: "SENT", sentAt: new Date(), externalId: data?.id ?? "" },
    });
    return { id: row.id, status: "SENT" };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await prisma.emailMessage.update({ where: { id: row.id }, data: { status: "FAILED", error } });
    return { id: row.id, status: "FAILED", error };
  }
}
