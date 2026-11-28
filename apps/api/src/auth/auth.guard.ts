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
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { hashToken } from "@iinone/core/auth";
import { parseRoles, type Role } from "@iinone/core/domain";
import { isSuperAdmin } from "@iinone/core/platform";
import { safeZone } from "@iinone/core/timezone";
import { PrismaService } from "../prisma/prisma.service.js";

export const SESSION_COOKIE = "session";

/** The operator's address is never handed to a tenant account, so it cannot be confused with one. */
export function refuseOperatorEmail(email: string) {
  if (isSuperAdmin(email, process.env.SUPER_ADMIN_EMAIL)) throw new BadRequestException("That email address is reserved.");
}

/**
 * The platform operator is not a user: SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD
 * in the env are the whole account, and either one left blank switches it off.
 * Its session is a signed cookie, not a Session row, so changing either value
 * signs it out everywhere.
 * ponytail: the password is also the signing key, so a stolen cookie can be
 * guessed against offline; use a long random password, or add a separate
 * SESSION_SECRET if that ever matters.
 */
const OPERATOR_TOKEN = "op.";
const OPERATOR_HOURS = 12;
const operatorEnv = () => {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const password = process.env.SUPER_ADMIN_PASSWORD ?? "";
  return email && password ? { email, password } : null;
};
const sign = (key: string, payload: string) => createHmac("sha256", key).update(payload).digest("base64url");
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** A session token if these are the operator's credentials, else null. */
export function operatorLogin(email: string, password: string) {
  const op = operatorEnv();
  if (!op || email.trim().toLowerCase() !== op.email || !same(password, op.password)) return null;
  const expires = new Date(Date.now() + OPERATOR_HOURS * 3_600_000);
  return { token: `${OPERATOR_TOKEN}${expires.getTime()}.${sign(op.password, `${op.email}.${expires.getTime()}`)}`, expires };
}

function operatorActor(token: string): Actor | null {
  const op = operatorEnv();
  const [exp = "", sig = ""] = token.slice(OPERATOR_TOKEN.length).split(".");
  if (!op || !(Number(exp) > Date.now()) || !same(sig, sign(op.password, `${op.email}.${exp}`))) return null;
  return {
    id: "",
    name: "Platform operator",
    email: op.email,
    roles: [],
    bodyId: "",
    organizationId: null,
    timeZone: "",
    zone: "UTC",
    bodyZone: "UTC",
    activitySeenAt: null,
    superAdmin: true,
  };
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
  /** The platform operator (SUPER_ADMIN_EMAIL). Belongs to no body; sees every body through /platform. */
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

/** Lets the operator through as well. The operator belongs to no body, so only routes that need none. */
export const OperatorAllowed = () => SetMetadata("operator", true);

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

    if (token.startsWith(OPERATOR_TOKEN)) {
      const op = operatorActor(token);
      if (!op) throw new UnauthorizedException();
      if (!meta("platform") && !meta("operator")) throw new ForbiddenException();
      req.actor = op;
      return true;
    }

    const s = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { body: { select: { suspendedAt: true, timeZone: true } } } } },
    });
    if (!s || s.expiresAt < new Date()) throw new UnauthorizedException();

    const u = s.user;
    // Suspension also deletes the body's sessions; this catches any minted since.
    if (u.body.suspendedAt) throw new UnauthorizedException();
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
      superAdmin: false,
    };
    // Removing every role is how a person is deactivated; it has to mean something.
    if (req.actor.roles.length === 0) throw new ForbiddenException("This account has been deactivated.");
    if (meta("platform")) throw new ForbiddenException();
    if (req.actor.roles.includes("CLIENT") && !meta("clients")) throw new ForbiddenException();
    return true;
  }
}
