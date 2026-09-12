import { prisma } from "./db.ts";

/**
 * The link an invite or reset email carried, when that email never left the
 * building. With no transport configured the outbox is the only copy, so the
 * person's page hands it over rather than making the administrator dig.
 * Returns null once an email was actually delivered: a link that reached its
 * owner is not for anyone else to see.
 */
export async function undeliveredAuthLink(email: string): Promise<string | null> {
  const last = await prisma.emailMessage.findFirst({
    where: { kind: "AUTH", to: email },
    orderBy: { createdAt: "desc" },
    select: { status: true, bodyHtml: true },
  });
  if (!last || last.status === "SENT") return null;
  return last.bodyHtml.match(/href="([^"]+)"/)?.[1] ?? null;
}
