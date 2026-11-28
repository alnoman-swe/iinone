import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { IsArray, IsBoolean, IsIn, IsInt, IsISO4217CurrencyCode, IsNumber, IsOptional, IsString, Max, Min } from "class-validator";
import { CurrentActor, type Actor } from "../auth/auth.guard.js";
import { ClientsService } from "./clients.service.js";

class ClientDto {
  @IsString() name!: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() sector?: string;
  @IsOptional() @IsString() naceCode?: string;
  @IsOptional() @IsString() iafCodes?: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsString() billingEmail?: string;
  @IsOptional() @IsISO4217CurrencyCode() baseCurrency?: string;
}

class NewClientDto extends ClientDto {
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) employees?: number;
  @IsOptional() @IsBoolean() openLead?: boolean;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() source?: string;
}

class OpenCycleDto {
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsNumber() estimatedValue?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() scopeStatement?: string;
}

class SiteDto {
  @IsString() name!: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) employees?: number;
  @IsOptional() @IsIn(["HEAD_OFFICE", "SATELLITE", "TEMPORARY"]) kind?: string;
  @IsOptional() @IsString() processes?: string;
}

@Controller("clients")
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  list(@CurrentActor() a: Actor) {
    return this.clients.list(a.bodyId);
  }

  @Post()
  create(@CurrentActor() a: Actor, @Body() dto: NewClientDto) {
    return this.clients.create(a, dto);
  }

  @Get(":id")
  overview(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.overview(a.bodyId, id);
  }

  @Patch(":id")
  @HttpCode(204)
  update(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ClientDto) {
    return this.clients.update(a, id, dto);
  }

  @Get(":id/header")
  header(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.header(a.bodyId, id);
  }

  @Get(":id/sites")
  sites(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.sites(a.bodyId, id);
  }

  @Post(":id/sites")
  addSite(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: SiteDto) {
    return this.clients.addClientSite(a, id, dto);
  }

  @Delete(":id/sites/:siteId")
  @HttpCode(204)
  removeSite(@CurrentActor() a: Actor, @Param("id") id: string, @Param("siteId") siteId: string) {
    return this.clients.removeClientSite(a, id, siteId);
  }

  @Get(":id/cycles")
  cycles(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.cycles(a.bodyId, id);
  }

  @Post(":id/cycles")
  openCycle(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: OpenCycleDto) {
    return this.clients.openCycle(a, id, dto);
  }

  @Get(":id/billing")
  billing(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.billing(a.bodyId, id);
  }

  @Get(":id/appointments")
  appointments(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.appointments(a.bodyId, id);
  }

  @Get(":id/activity")
  activity(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.activity(a.bodyId, id);
  }

  @Post(":id/invite")
  invite(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.clients.invite(a, id);
  }
}
