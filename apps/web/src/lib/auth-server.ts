import { rawPrisma, withBody } from "@/lib/db";
import { mintToken, tokenExpiry } from "@iinone/core/auth";
import { sendEmail } from "@/lib/email/send";
import { appUrl } from "@/lib/routes";

/**
 * Lives outside the "use server" files on purpose: everything those export is
 * reachable by POST, and this returns a link that sets someone's password.
 */
/**
 * Mints a single-use link and puts it in the outbox. Returns the URL so a
 * screen can hand it over directly when no email transport is configured.
 */
export async function sendAuthLink(userId: string, kind: "INVITE" | "RESET", bodyId: string) {
  const user = await rawPrisma.user.findUniqueOrThrow({ where: { id: userId } });
  const { token, hash } = mintToken();
  await rawPrisma.authToken.create({ data: { tokenHash: hash, userId, kind, expiresAt: tokenExpiry(kind) } });

  const url = `${appUrl()}/set-password/${token}`;
  const invite = kind === "INVITE";
  await withBody(bodyId, () =>
    sendEmail({
      to: user.email,
      kind: "AUTH",
      message: {
        subject: invite ? "You have been invited to IINONE" : "Reset your IINONE password",
        bodyHtml:
          `<p>Hello ${user.name},</p>` +
          `<p><a href="${url}">${invite ? "Set your password" : "Choose a new password"}</a>. ` +
          `The link works once and expires ${invite ? "in 7 days" : "in an hour"}.</p>`,
      },
    }),
  );
  return url;
}

