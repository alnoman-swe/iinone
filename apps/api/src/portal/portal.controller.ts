import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UploadedFiles, UseInterceptors } from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import { IsBoolean, IsInt, IsOptional, IsString, IsNumber, Max, Min } from "class-validator";
import type { Request, Response } from "express";
import { ClientsAllowed, CurrentActor, type Actor } from "../auth/auth.guard.js";
import { PortalService, type Upload } from "./portal.service.js";

class FindingResponseDto {
  @IsOptional() @IsString() correction?: string;
  @IsOptional() @IsString() rootCause?: string;
  @IsOptional() @IsString() correctiveAction?: string;
}

class PlanAnswerDto {
  @IsString() answer!: string;
  @IsOptional() @IsString() note?: string;
}

class DecisionDto {
  @IsString() decision!: string;
  @IsOptional() @IsString() signerName?: string;
  @IsOptional() @IsString() signerTitle?: string;
  @IsOptional() @IsString() signature?: string;
  @IsOptional() @IsBoolean() consent?: boolean;
}

/** The signer's address: the first hop the web app forwarded, else the socket's. */
const clientIp = (req: Request) =>
  String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.ip || "";

class ContactDto {
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() website?: string;
}

class SiteDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) employees?: number;
  @IsOptional() @IsString() processes?: string;
}

class UploadDto {
  @IsOptional() @IsString() findingId?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() note?: string;
}

/** Everything a portal client may do; the service checks they own what they touch. */
@ClientsAllowed()
@Controller()
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get("portal/cycles")
  home(@CurrentActor() a: Actor) {
    return this.portal.home(a);
  }

  @Get("portal/cycles/:id")
  cycle(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.cycle(a, id);
  }

  @Get("portal/cycles/:id/frame")
  frame(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.frame(a, id);
  }

  @Get("portal/cycles/:id/milestones")
  milestones(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.milestones(a, id);
  }

  @Get("portal/cycles/:id/templates/:key")
  template(@CurrentActor() a: Actor, @Param("id") id: string, @Param("key") key: string) {
    return this.portal.template(a, id, key);
  }

  @Get("portal/cycles/:id/certificate")
  certificate(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.certificate(a, id);
  }

  @Get("portal/cycles/:id/files")
  files(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.files(a, id);
  }

  @Get("portal/cycles/:id/invoices")
  invoices(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.invoiceList(a, id);
  }

  @Get("portal/cycles/:id/appointments")
  appointments(@CurrentActor() a: Actor, @Param("id") id: string, @Query("type") type?: string) {
    return this.portal.appointments(a, id, type);
  }

  @Post("portal/findings/:id/respond")
  respond(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: FindingResponseDto) {
    return this.portal.respondToFinding(a, id, dto);
  }

  @Post("portal/audits/:id/plan")
  answerPlan(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: PlanAnswerDto) {
    return this.portal.answerPlan(a, id, dto.answer, dto.note);
  }

  @Post("portal/proposals/:id/decide")
  decide(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: DecisionDto, @Req() req: Request) {
    const { decision, ...sign } = dto;
    return this.portal.decideProposal(a, id, decision, sign, clientIp(req));
  }

  @Put("portal/organisation")
  contact(@CurrentActor() a: Actor, @Body() dto: ContactDto) {
    return this.portal.saveContact(a, dto);
  }

  @Post("portal/sites")
  addSite(@CurrentActor() a: Actor, @Body() dto: SiteDto) {
    return this.portal.saveSite(a, null, dto);
  }

  @Put("portal/sites/:id")
  saveSite(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: SiteDto) {
    return this.portal.saveSite(a, id, dto);
  }

  @Delete("portal/sites/:id")
  removeSite(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.removeSite(a, id);
  }

  @Post("portal/cycles/:id/files")
  // A little over the 10 MB rule, so the service gives the reason rather than multer.
  @UseInterceptors(FilesInterceptor("file", 20, { limits: { fileSize: 10 * 1024 * 1024 + 1 } }))
  upload(@CurrentActor() a: Actor, @Param("id") id: string, @UploadedFiles() files: Upload[] = [], @Body() dto: UploadDto) {
    return this.portal.upload(a, id, files, dto);
  }

  @Delete("portal/files/:id")
  deleteFile(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.portal.deleteFile(a, id);
  }

  /**
   * Staff or the owning client. Always an attachment with sniffing off: a
   * client's upload is never rendered inside our origin, whatever it claims to be.
   */
  @Get("files/:id")
  async download(@CurrentActor() a: Actor, @Param("id") id: string, @Res() res: Response) {
    const file = await this.portal.download(a, id);
    res
      .type("application/octet-stream")
      .set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .set("X-Content-Type-Options", "nosniff")
      .set("Cache-Control", "private, no-store")
      .send(Buffer.from(file.data));
  }
}
