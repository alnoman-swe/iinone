import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from "@nestjs/common";
import { IsString } from "class-validator";
import type { Response } from "express";
import { CurrentActor, PlatformOnly, type Actor } from "../auth/auth.guard.js";
import { PlatformService } from "./platform.service.js";

class SuspendDto {
  @IsString() reason!: string;
}

@PlatformOnly()
@Controller("platform")
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get("overview")
  overview() {
    return this.platform.overview();
  }

  @Get("bodies")
  bodies(@Query("q") q?: string) {
    return this.platform.bodies(q);
  }

  @Get("bodies/:id")
  body(@Param("id") id: string) {
    return this.platform.body(id);
  }

  @Post("bodies/:id/suspend")
  @HttpCode(204)
  suspend(@Param("id") id: string, @Body() dto: SuspendDto, @CurrentActor() a: Actor) {
    return this.platform.suspend(id, dto.reason, a);
  }

  @Post("bodies/:id/reactivate")
  @HttpCode(204)
  reactivate(@Param("id") id: string, @CurrentActor() a: Actor) {
    return this.platform.reactivate(id, a);
  }

  @Get("users")
  users(@Query("q") q?: string) {
    return this.platform.users(q);
  }

  @Post("users/:id/reset")
  reset(@Param("id") id: string, @CurrentActor() a: Actor) {
    return this.platform.resetLink(id, a);
  }

  @Post("users/:id/sign-out")
  signOut(@Param("id") id: string, @CurrentActor() a: Actor) {
    return this.platform.signOut(id, a);
  }

  @Post("users/:id/impersonate")
  @HttpCode(200)
  impersonate(@Param("id") id: string, @CurrentActor() a: Actor, @Res({ passthrough: true }) res: Response) {
    return this.platform.impersonate(id, a, res);
  }
}
