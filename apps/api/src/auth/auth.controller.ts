import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import { IsEmail, IsString } from "class-validator";
import type { Request, Response } from "express";
import { hashToken, mintToken, tokenExpiry, verifyPassword } from "@iinone/core/auth";
import { PrismaService } from "../prisma/prisma.service.js";
import { CurrentActor, Public, SESSION_COOKIE, type Actor } from "./auth.guard.js";

class LoginDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
}

const homeFor = (roles: string) => (roles.includes("CLIENT") ? "/portal" : "/work");

@Controller("auth")
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.trim().toLowerCase() } });
    // One message for both failures: which half was wrong is not the caller's business.
    if (!user || !(await verifyPassword(dto.password, user.passwordHash)))
      throw new UnauthorizedException("Email or password is incorrect.");

    const { token, hash } = mintToken();
    const expires = tokenExpiry("SESSION");
    await this.prisma.session.create({ data: { tokenHash: hash, userId: user.id, expiresAt: expires } });
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      expires,
    });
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

  @Get("me")
  me(@CurrentActor() actor: Actor) {
    return actor;
  }
}
