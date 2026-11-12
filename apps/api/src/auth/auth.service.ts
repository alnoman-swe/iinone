import { BadRequestException, Injectable } from "@nestjs/common";
import type { Response } from "express";
import { hashPassword, hashToken, isLive, MIN_PASSWORD, mintToken, tokenExpiry } from "@iinone/core/auth";
import { BOOTSTRAP_STAGES, BOOTSTRAP_TEMPLATES } from "@iinone/core/bootstrap";
import { ROLES } from "@iinone/core/domain";
import { EmailService } from "../email/email.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SESSION_COOKIE } from "./auth.guard.js";

/**
 * The front door: accounts, sessions and single-use links.
 *
 * Everything here runs before there is a tenant, so it reads through the
 * unscoped client and looks people up by the one globally unique thing they
 * have — their email. The moment a body is known, work moves to `scoped()`.
 */

const STAFF_ROLES = Object.keys(ROLES)
  .filter((r) => r !== "CLIENT")
  .join(",");

export const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** The web app's top-level routes: a body at one of these would never be reached at /<slug>. */
export const RESERVED_SLUGS = new Set(
  "api activity appointments audits cases clients cycles findings forms invoices pipeline register reviews schedule settings work forgot login set-password signup platform portal pay book".split(" "),
);

export const homeFor = (roles: string) => (roles.includes("CLIENT") ? "/portal" : "/work");

const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type SignupInput = {
  bodyName: string;
  name: string;
  email: string;
  password: string;
  slug?: string;
  country?: string;
  currency?: string;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  async startSession(res: Response, userId: string) {
    const { token, hash } = mintToken();
    const expires = tokenExpiry("SESSION");
    await this.prisma.session.create({ data: { tokenHash: hash, userId, expiresAt: expires } });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      expires,
    });
  }

  async signup(input: SignupInput) {
    const bodyName = input.bodyName.trim();
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();
    const slug = slugify(input.slug?.trim() || bodyName);

    if (!bodyName || !name || !email.includes("@"))
      throw new BadRequestException("The certification body's name, your name and an email address are required.");
    if (!slug) throw new BadRequestException("Choose a web address using letters and numbers.");
    if (RESERVED_SLUGS.has(slug)) throw new BadRequestException("That web address is reserved. Choose another.");
    if (input.password.length < MIN_PASSWORD)
      throw new BadRequestException(`Use a password of at least ${MIN_PASSWORD} characters.`);
    if (await this.prisma.user.findUnique({ where: { email } }))
      throw new BadRequestException("That email already has an account. Sign in instead.");
    if (await this.prisma.certificationBody.findUnique({ where: { slug } }))
      throw new BadRequestException("That web address is taken. Choose another.");

    const passwordHash = await hashPassword(input.password);
    return this.prisma.$transaction(async (tx) => {
      const body = await tx.certificationBody.create({
        data: {
          slug,
          tradingName: bodyName,
          legalName: bodyName,
          country: input.country?.trim() ?? "",
          baseCurrency: input.currency?.trim() || "USD",
        },
      });
      // The founder wears every hat until they invite colleagues.
      const user = await tx.user.create({
        data: { bodyId: body.id, name, email, roles: STAFF_ROLES, passwordHash },
      });
      await tx.pipelineStage.createMany({ data: BOOTSTRAP_STAGES.map((s) => ({ ...s, bodyId: body.id })) });
      for (const t of BOOTSTRAP_TEMPLATES) await tx.formTemplate.create({ data: { ...t, bodyId: body.id } });
      await tx.auditLog.create({
        data: { bodyId: body.id, actorId: user.id, action: "Certification body created", detail: bodyName },
      });
      return user;
    });
  }

  /** Mints a single-use link and puts it in the outbox. Returns the URL. */
  async sendAuthLink(userId: string, kind: "INVITE" | "RESET") {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { body: true } });
    const bodyName = user.body.tradingName || user.body.legalName;
    const { token, hash } = mintToken();
    await this.prisma.authToken.create({ data: { tokenHash: hash, userId, kind, expiresAt: tokenExpiry(kind) } });

    const url = `${appUrl()}/set-password/${token}`;
    const invite = kind === "INVITE";
    await this.email.send(user.bodyId, {
      to: user.email,
      kind: "AUTH",
      message: {
        subject: invite ? `${bodyName} has invited you to IINONE` : "Reset your IINONE password",
        bodyHtml:
          `<p>Hello ${user.name},</p>` +
          `<p><a href="${url}">${invite ? "Set your password" : "Choose a new password"}</a>. ` +
          `The link works once and expires ${invite ? "in 7 days" : "in an hour"}.</p>`,
      },
    });
    return url;
  }

  /** Consumes the link; returns the user to sign in. */
  async setPassword(token: string, password: string) {
    const row = await this.prisma.authToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!row || !isLive(row))
      throw new BadRequestException("This link has expired or was already used. Ask for a new one.");
    if (password.length < MIN_PASSWORD)
      throw new BadRequestException(`Use a password of at least ${MIN_PASSWORD} characters.`);

    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
      this.prisma.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
      // A new password signs every other device out.
      this.prisma.session.deleteMany({ where: { userId: row.userId } }),
    ]);
    return row.user;
  }
}
