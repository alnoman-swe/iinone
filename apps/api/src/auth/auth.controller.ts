import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { IsEmail, IsOptional, IsString } from "class-validator";
import type { Request, Response } from "express";
import { hashToken, verifyPassword } from "@iinone/core/auth";
import { isSuperAdmin } from "@iinone/core/platform";
import { PrismaService } from "../prisma/prisma.service.js";
import { ClientsAllowed, CurrentActor, Public, SESSION_COOKIE, type Actor } from "./auth.guard.js";
import { AuthService, homeFor, RESERVED_SLUGS, slugify } from "./auth.service.js";

class LoginDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
}

class SignupDto {
  @IsString() bodyName!: string;
  @IsString() name!: string;
  @IsString() email!: string;
  @IsString() password!: string;
  @IsOptional() @IsString() slug?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() currency?: string;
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
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.trim().toLowerCase() },
      omit: { passwordHash: false },
      include: { body: { select: { suspendedAt: true } } },
    });
    // One message for both failures: which half was wrong is not the caller's business.
    if (!user || !(await verifyPassword(dto.password, user.passwordHash)))
      throw new UnauthorizedException("Email or password is incorrect.");
    // Said only after the password checks out, so it reveals nothing to a guesser.
    if (user.body.suspendedAt && !isSuperAdmin(user.email, process.env.SUPER_ADMIN_EMAILS))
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
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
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
