import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { IsISO4217CurrencyCode, IsOptional, IsString, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { hashToken, verifyPassword } from "@iinone/core/auth";
import { PrismaService } from "../prisma/prisma.service.js";
import { ClientsAllowed, CurrentActor, OperatorAllowed, operatorLogin, Public, SESSION_COOKIE, type Actor } from "./auth.guard.js";
import { AuthService, homeFor, RESERVED_SLUGS, setSessionCookie, slugify } from "./auth.service.js";

class LoginDto {
  // Any stored address must be able to sign in; login trims and compares.
  @IsString() @MaxLength(320) email!: string;
  @IsString() password!: string;
}

class SignupDto {
  @IsString() bodyName!: string;
  @IsString() name!: string;
  @IsString() email!: string;
  @IsString() password!: string;
  @IsOptional() @IsString() slug?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsISO4217CurrencyCode() currency?: string;
}

class ForgotDto {
  @IsString() email!: string;
}

class SetPasswordDto {
  @IsString() token!: string;
  @IsString() password!: string;
}

class DevLoginDto {
  @IsString() userId!: string;
}

/** Refused flat outside development, so these routes cannot exist in a build. */
const devOnly = () => {
  if (process.env.NODE_ENV !== "development") throw new NotFoundException();
};

/**
 * At most `limit` hits per key per window, then 429 until it passes. Keyed by
 * email, not IP: every request reaches us from the Next server's address.
 * ponytail: per-process memory; move to the database or Redis when running
 * more than one API instance.
 */
function limiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return {
    blocked(key: string) {
      const now = Date.now();
      const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      hits.set(key, recent);
      if (hits.size > 50_000) hits.clear();
      return recent.length >= limit;
    },
    hit: (key: string) => hits.set(key, [...(hits.get(key) ?? []), Date.now()]),
    clear: (key: string) => hits.delete(key),
  };
}
const TOO_MANY = () => new HttpException("Too many attempts. Wait 15 minutes and try again.", HttpStatus.TOO_MANY_REQUESTS);
const failedLogins = limiter(10, 15 * 60_000);
const resetMails = limiter(5, 60 * 60_000);

@Controller("auth")
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const email = dto.email.trim().toLowerCase();
    if (failedLogins.blocked(email)) throw TOO_MANY();
    const op = operatorLogin(email, dto.password);
    if (op) {
      failedLogins.clear(email);
      setSessionCookie(res, op.token, op.expires);
      return { home: "/platform" };
    }
    const user = await this.prisma.user.findUnique({
      where: { email },
      omit: { passwordHash: false },
      include: { body: { select: { suspendedAt: true } } },
    });
    // One message for both failures: which half was wrong is not the caller's business.
    if (!user || !(await verifyPassword(dto.password, user.passwordHash))) {
      failedLogins.hit(email);
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    failedLogins.clear(email);
    // Said only after the password checks out, so it reveals nothing to a guesser.
    if (user.body.suspendedAt)
      throw new UnauthorizedException("This account is suspended. Contact support to restore access.");
    await this.auth.startSession(res, user.id);
    return { home: homeFor(user.roles) };
  }

  @Public()
  @Post("signup")
  async signup(@Body() dto: SignupDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.signup(dto);
    await this.auth.startSession(res, user.id);
    return { home: "/work" };
  }

  /** Signup asks as the person types. Slugs are public addresses, so saying one is taken leaks nothing. */
  @Public()
  @Get("slug/:slug")
  async slugAvailable(@Param("slug") raw: string) {
    const slug = slugify(raw);
    const taken =
      !slug ||
      RESERVED_SLUGS.has(slug) ||
      !!(await this.prisma.certificationBody.findUnique({ where: { slug }, select: { id: true } }));
    return { slug, available: !taken };
  }

  @Public()
  @Post("forgot")
  @HttpCode(204)
  async forgot(@Body() dto: ForgotDto) {
    const email = dto.email.trim().toLowerCase();
    // Silently: a 429 here would say the address is being asked about.
    if (resetMails.blocked(email)) return;
    resetMails.hit(email);
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Identical either way: the form must not reveal which addresses have accounts.
    if (user) await this.auth.sendAuthLink(user.id, "RESET");
  }

  @Public()
  @Post("set-password")
  @HttpCode(200)
  async setPassword(@Body() dto: SetPasswordDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.setPassword(dto.token, dto.password);
    await this.auth.startSession(res, user.id);
    return { home: homeFor(user.roles) };
  }

  @Public()
  @Post("logout")
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token: string | undefined = req.cookies?.[SESSION_COOKIE];
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    res.clearCookie(SESSION_COOKIE, { path: "/" });
  }

  @ClientsAllowed()
  @OperatorAllowed()
  @Get("me")
  me(@CurrentActor() actor: Actor) {
    return actor;
  }

  @Public()
  @Get("dev/users")
  devUsers() {
    devOnly();
    return this.prisma.user.findMany({
      orderBy: [{ body: { slug: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, roles: true, body: { select: { slug: true } } },
    });
  }

  /** Wipes the database back to the demo seed, which clears every session too. */
  @Public()
  @Post("dev/reset")
  @HttpCode(204)
  async devReset() {
    devOnly();
    const { runSeed } = await import("../seed/seed.js");
    await runSeed();
  }

  @Public()
  @Post("dev/login")
  @HttpCode(200)
  async devLogin(@Body() dto: DevLoginDto, @Res({ passthrough: true }) res: Response) {
    devOnly();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: dto.userId } });
    await this.auth.startSession(res, user.id);
    return { home: homeFor(user.roles) };
  }
}
