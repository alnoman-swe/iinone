import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { hashToken } from "@iinone/core/auth";
import { parseRoles, type Role } from "@iinone/core/domain";
import { isSuperAdmin } from "@iinone/core/platform";
import { safeZone } from "@iinone/core/timezone";
import { PrismaService } from "../prisma/prisma.service.js";

export const SESSION_COOKIE = "session";

/**
 * Operator rights follow the email, so no request may claim an allowlisted
 * address it does not already hold. An operator signs up first, then is
 * added to SUPER_ADMIN_EMAILS.
 */
export function refuseOperatorEmail(email: string) {
  if (isSuperAdmin(email, process.env.SUPER_ADMIN_EMAILS)) throw new BadRequestException("That email address is reserved.");
}

export type Actor = {
  id: string;
  name: string;
  email: string;
  roles: Role[];
  /** The certification body this person belongs to. Every query is scoped to it. */
  bodyId: string;
  /** Set for CLIENT users. Every portal query is scoped to it. */
  organizationId: string | null;
  timeZone: string;
  /** The zone this person reads clock times in: their own, else the body's. */
  zone: string;
  /** The office's zone. What "today" means for every calendar date (todayIn(bodyZone)). */
  bodyZone: string;
  activitySeenAt: Date | null;
  /** A platform operator (SUPER_ADMIN_EMAILS). Sees every body through /platform. */
  superAdmin: boolean;
};

type AuthedRequest = Request & { actor?: Actor };

/** Opts a route out of the global session guard. */
export const Public = () => SetMetadata("public", true);

/**
 * Lets portal (CLIENT) users through. Everything else is staff-only by default,
 * so a forgotten decorator fails closed.
 */
export const ClientsAllowed = () => SetMetadata("clients", true);

/** Platform operators only. Reads across every body, so it is refused to everyone else. */
export const PlatformOnly = () => SetMetadata("platform", true);

export const need = (actor: Actor, roles: Role[], what: string) => {
  if (!roles.some((r) => actor.roles.includes(r)))
    throw new ForbiddenException(`${what} requires the ${roles.join(" or ")} role.`);
};

/** The signed-in person; only on routes the guard let through. */
export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().actor!,
);

/** Every route needs a live staff session unless marked @Public() or @ClientsAllowed(). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const meta = (key: string) => this.reflector.getAllAndOverride<boolean>(key, [ctx.getHandler(), ctx.getClass()]);
    if (meta("public")) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token: string | undefined = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException();
    const s = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { body: { select: { suspendedAt: true, timeZone: true } } } } },
    });
    if (!s || s.expiresAt < new Date()) throw new UnauthorizedException();

    const u = s.user;
    const superAdmin = isSuperAdmin(u.email, process.env.SUPER_ADMIN_EMAILS);
    // Suspension also deletes the body's sessions; this catches any minted since.
    if (u.body.suspendedAt && !superAdmin) throw new UnauthorizedException();
    req.actor = {
      id: u.id,
      name: u.name,
      email: u.email,
      roles: parseRoles(u.roles),
      bodyId: u.bodyId,
      organizationId: u.organizationId,
      timeZone: u.timeZone,
      zone: safeZone(u.timeZone, safeZone(u.body.timeZone)),
      bodyZone: safeZone(u.body.timeZone),
      activitySeenAt: u.activitySeenAt,
      superAdmin,
    };
    // Removing every role is how a person is deactivated; it has to mean something.
    if (req.actor.roles.length === 0) throw new ForbiddenException("This account has been deactivated.");
    if (meta("platform") && !superAdmin) throw new ForbiddenException();
    if (req.actor.roles.includes("CLIENT") && !meta("clients")) throw new ForbiddenException();
    return true;
  }
}
