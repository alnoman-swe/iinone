import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsArray, IsBoolean, IsNumber, IsOptional, IsString, ValidateNested } from "class-validator";
import { ClientsAllowed, CurrentActor, Public, type Actor } from "../auth/auth.guard.js";
import { AppointmentsService } from "./appointments.service.js";

class ApptDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() time?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsNumber() durationMins?: number;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() organizationId?: string;
  @IsOptional() @IsString() cycleId?: string;
  @IsOptional() @IsBoolean() notify?: boolean;
}

class StatusDto {
  @IsString() status!: string;
  @IsOptional() @IsString() reason?: string;
}

class WindowDto {
  @IsNumber() day!: number;
  @IsString() from!: string;
  @IsString() to!: string;
}

class LinkDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() slug?: string;
  @IsOptional() @IsString() purpose?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsNumber() durationMins?: number;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => WindowDto) windows?: WindowDto[];
  @IsOptional() @IsNumber() noticeHours?: number;
  @IsOptional() @IsNumber() horizonDays?: number;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() timeZone?: string;
  @IsOptional() @IsBoolean() createsLead?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}

class BookingDto {
  @IsString() start!: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() timeZone?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() cycleId?: string;
}

class EnquiryDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() sector?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsNumber() employees?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() message?: string;
  @IsOptional() @IsString() src?: string;
}

class ReasonDto {
  @IsOptional() @IsString() reason?: string;
}

class MoveDto {
  @IsString() start!: string;
}

@Controller()
export class AppointmentsController {
  constructor(private readonly appts: AppointmentsService) {}

  @Get("appointments")
  diary(@CurrentActor() a: Actor) {
    return this.appts.diary(a);
  }

  @Post("appointments")
  create(@CurrentActor() a: Actor, @Body() dto: ApptDto) {
    return this.appts.create(a, dto);
  }

  @Put("appointments/:id")
  update(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ApptDto) {
    return this.appts.update(a, id, dto);
  }

  @Post("appointments/:id/status")
  setStatus(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: StatusDto) {
    return this.appts.setStatus(a, id, dto.status, dto.reason);
  }

  @Get("booking-links")
  links(@CurrentActor() a: Actor) {
    return this.appts.links(a);
  }

  @Post("booking-links")
  createLink(@CurrentActor() a: Actor, @Body() dto: LinkDto) {
    return this.appts.saveLink(a, null, dto);
  }

  @Put("booking-links/:id")
  updateLink(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: LinkDto) {
    return this.appts.saveLink(a, id, dto);
  }

  @Post("booking-links/:id/toggle")
  @HttpCode(204)
  toggleLink(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.appts.toggleLink(a, id);
  }

  @Delete("booking-links/:id")
  @HttpCode(204)
  deleteLink(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.appts.deleteLink(a, id);
  }

  // A client booking from their portal: the same door, with their session behind it.
  @ClientsAllowed()
  @Post("portal/book/:body/:slug")
  portalBook(@CurrentActor() a: Actor, @Param("body") body: string, @Param("slug") slug: string, @Body() dto: BookingDto) {
    return this.appts.book(body, slug, dto, a);
  }

  @ClientsAllowed()
  @Post("appointments/:id/client-cancel")
  clientCancel(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ReasonDto) {
    return this.appts.clientCancel(a, id, dto.reason);
  }

  @ClientsAllowed()
  @Post("appointments/:id/client-reschedule")
  clientReschedule(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: MoveDto) {
    return this.appts.clientReschedule(a, id, dto.start);
  }
}

/** Nothing here is authenticated: each route derives what it may touch from the slug or token. */
@Public()
@Controller("public/:body")
export class PublicController {
  constructor(private readonly appts: AppointmentsService) {}

  @Get()
  body(@Param("body") body: string) {
    return this.appts.publicBody(body);
  }

  /** ?number=… because certificate numbers contain slashes. */
  @Get("certificates/verify")
  verifyCertificate(@Param("body") body: string, @Query("number") number = "") {
    return this.appts.verifyCertificate(body, number);
  }

  @Get("book/:slug")
  bookingPage(@Param("body") body: string, @Param("slug") slug: string) {
    return this.appts.bookingPage(body, slug);
  }

  @Post("book/:slug")
  book(@Param("body") body: string, @Param("slug") slug: string, @Body() dto: BookingDto) {
    // A cycle can only be attached through the portal route, with a session.
    return this.appts.book(body, slug, { ...dto, cycleId: undefined });
  }

  @Get("appointment/:token")
  appointment(@Param("body") body: string, @Param("token") token: string) {
    return this.appts.appointmentPage(body, token);
  }

  @Post("appointment/:token/cancel")
  cancel(@Param("body") body: string, @Param("token") token: string, @Body() dto: ReasonDto) {
    return this.appts.cancelByToken(body, token, dto.reason);
  }

  @Post("enquire")
  @HttpCode(204)
  enquire(@Param("body") body: string, @Body() dto: EnquiryDto) {
    return this.appts.enquire(body, dto);
  }
}
