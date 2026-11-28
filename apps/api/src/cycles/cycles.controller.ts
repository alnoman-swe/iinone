import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { IsArray, IsISO8601, IsIn, IsNumber, IsObject, IsOptional, IsString, ValidateIf } from "class-validator";
import { FINDING_STATES, FINDING_TYPES, REVIEW_OUTCOMES, REVIEW_TYPES, STATES, TEAM_ROLES, type State } from "@iinone/core/domain";
import type { FeeInput } from "@iinone/core/manday/fees";
import type { AuditInput } from "@iinone/core/manday/types";
import { ClientsAllowed, CurrentActor, type Actor } from "../auth/auth.guard.js";
import { CyclesService } from "./cycles.service.js";

class NewCycleDto {
  @IsString() name!: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() sector?: string;
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
  @IsOptional() @IsNumber() employees?: number;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsNumber() estimatedValue?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() nextAction?: string;
  @ValidateIf((o) => !!o.nextActionAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) nextActionAt?: string;
}

class TransitionDto {
  @IsIn(Object.keys(STATES)) to!: State;
}

class FormDto {
  @IsOptional() @IsObject() data?: Record<string, unknown>;
  @IsOptional() @IsString() scope?: string;
}

class AprDto {
  @IsObject() input!: AuditInput;
  @IsObject() feeInput!: FeeInput;
}

class StatusDto {
  @IsIn(["DRAFT", "SENT", "ACCEPTED", "DECLINED"]) status!: string;
}

class RiskDto {
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsNumber() likelihood?: number;
  @IsOptional() @IsNumber() impact?: number;
  @IsOptional() @IsString() treatment?: string;
}

class PlanDto {
  @IsIn(["STAGE1", "STAGE2", "SURVEILLANCE", "RECERTIFICATION", "SPECIAL"]) type!: string;
}

class SiteDto {
  @IsString() name!: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsNumber() employees?: number;
  @IsOptional() @IsIn(["HEAD_OFFICE", "SATELLITE", "TEMPORARY"]) kind?: string;
  @IsOptional() @IsString() processes?: string;
}

class TeamDto {
  @IsString() userId!: string;
  @IsOptional() @IsIn(Object.keys(TEAM_ROLES)) role?: string;
}

class CompleteDto {
  @IsOptional() @IsString() actualStart?: string;
  @IsOptional() @IsString() actualEnd?: string;
  @IsOptional() @IsString() conclusion?: string;
  @IsOptional() @IsString() recommendation?: string;
}

class PlanAgreementDto {
  @IsString() how!: string;
}

class AuditDayDto {
  @IsString() date!: string;
  @IsOptional() @IsString() siteId?: string;
  @IsOptional() @IsNumber() days?: number;
  @IsOptional() @IsString() note?: string;
}

class FindingDto {
  @IsOptional() @IsIn(Object.keys(FINDING_TYPES)) type?: string;
  @IsOptional() @IsString() clause?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() evidence?: string;
}

class FindingUpdateDto {
  @IsOptional() @IsIn(Object.keys(FINDING_STATES)) status?: string;
  @IsOptional() @IsString() correction?: string;
  @IsOptional() @IsString() rootCause?: string;
  @IsOptional() @IsString() correctiveAction?: string;
}

class ReviewDto {
  @IsOptional() @IsIn(Object.keys(REVIEW_TYPES)) type?: string;
  @IsOptional() @IsIn(Object.keys(REVIEW_OUTCOMES)) outcome?: string;
  @IsOptional() @IsString() comments?: string;
  @IsOptional() @IsString() auditEventId?: string;
}

@Controller("cycles")
export class CyclesController {
  constructor(private readonly cycles: CyclesService) {}

  @Post()
  create(@CurrentActor() a: Actor, @Body() dto: NewCycleDto) {
    const { nextActionAt, ...rest } = dto;
    return this.cycles.create(a, { ...rest, nextActionAt: nextActionAt ? new Date(nextActionAt) : null });
  }

  @Get(":id/header")
  header(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.header(a, id);
  }

  @Get(":id")
  overview(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.overview(a, id);
  }

  @Get(":id/apr")
  apr(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.apr(a, id);
  }

  @Put(":id/apr")
  @HttpCode(204)
  saveApr(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: AprDto) {
    return this.cycles.saveApr(a, id, dto.input, dto.feeInput);
  }

  @Get(":id/audits")
  audits(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.audits(a, id);
  }

  @Post(":id/audits")
  @HttpCode(204)
  planAudit(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: PlanDto) {
    return this.cycles.planAudit(a, id, dto.type);
  }

  @Get(":id/certificate")
  certificate(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.certificate(a, id);
  }

  @Get(":id/proposal")
  proposal(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.proposal(a, id);
  }

  @Post(":id/proposals")
  @HttpCode(204)
  createProposal(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.createProposal(a, id);
  }

  @Get(":id/documents")
  documents(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.documents(a, id);
  }

  @Get(":id/snapshots/:docId")
  snapshot(@CurrentActor() a: Actor, @Param("id") id: string, @Param("docId") docId: string) {
    return this.cycles.snapshotOf(a, id, docId);
  }

  @Get(":id/documents/:key")
  document(@CurrentActor() a: Actor, @Param("id") id: string, @Param("key") key: string, @Query("scope") scope = "") {
    return this.cycles.document(a, id, key, scope);
  }

  @Post(":id/transition")
  @HttpCode(204)
  transition(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: TransitionDto) {
    return this.cycles.transition(a, id, dto.to);
  }

  @ClientsAllowed()
  @Put(":id/forms/:key")
  @HttpCode(204)
  saveForm(@CurrentActor() a: Actor, @Param("id") id: string, @Param("key") key: string, @Body() dto: FormDto) {
    return this.cycles.saveForm(a, id, key, dto.data ?? {}, dto.scope ?? "");
  }

  @ClientsAllowed()
  @Post(":id/forms/:key/submit")
  @HttpCode(204)
  submitForm(@CurrentActor() a: Actor, @Param("id") id: string, @Param("key") key: string, @Body() dto: FormDto) {
    return this.cycles.submitForm(a, id, key, dto.scope ?? "");
  }

  @Post(":id/forms/:key/reopen")
  @HttpCode(204)
  reopenForm(@CurrentActor() a: Actor, @Param("id") id: string, @Param("key") key: string, @Body() dto: FormDto) {
    return this.cycles.reopenForm(a, id, key, dto.scope ?? "");
  }

  @Post(":id/risks")
  @HttpCode(204)
  addRisk(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: RiskDto) {
    return this.cycles.addRisk(a, id, dto);
  }

  @Post(":id/sites")
  @HttpCode(204)
  addSite(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: SiteDto) {
    return this.cycles.addSite(a, id, dto);
  }

  @Delete(":id/sites/:siteId")
  @HttpCode(204)
  removeSite(@CurrentActor() a: Actor, @Param("id") id: string, @Param("siteId") siteId: string) {
    return this.cycles.removeSite(a, id, siteId);
  }

  @Post(":id/reviews")
  @HttpCode(204)
  recordReview(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ReviewDto) {
    return this.cycles.recordReview(a, id, dto);
  }
}

/** Records addressed by their own id; each answer names the cycle to refresh. */
@Controller()
export class CycleRecordsController {
  constructor(private readonly cycles: CyclesService) {}

  @Post("aprs/:id/approve")
  approveApr(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.approveApr(a, id);
  }

  @Post("proposals/:id/status")
  setProposalStatus(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: StatusDto) {
    return this.cycles.setProposalStatus(a, id, dto.status);
  }

  @Post("audits/:id/team")
  assignTeamMember(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: TeamDto) {
    return this.cycles.assignTeamMember(a, id, dto.userId, dto.role);
  }

  @Delete("team-members/:id")
  removeTeamMember(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.removeTeamMember(a, id);
  }

  @Post("audits/:id/days")
  addAuditDay(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: AuditDayDto) {
    return this.cycles.addAuditDay(a, id, dto);
  }

  @Delete("audit-days/:id")
  removeAuditDay(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cycles.removeAuditDay(a, id);
  }

  /** The advance-notice sweep. What a daily cron would call; safe to press twice. */
  @Post("audit-notices")
  runAuditNotices(@CurrentActor() a: Actor) {
    return this.cycles.runAuditNotices(a);
  }

  @Post("audits/:id/complete")
  completeAudit(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: CompleteDto) {
    return this.cycles.completeAudit(a, id, dto);
  }

  @Post("audits/:id/plan-agreement")
  recordPlanAgreement(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: PlanAgreementDto) {
    return this.cycles.recordPlanAgreement(a, id, dto.how);
  }

  @Post("audits/:id/findings")
  addFinding(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: FindingDto) {
    return this.cycles.addFinding(a, id, dto);
  }

  @Post("findings/:id")
  updateFinding(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: FindingUpdateDto) {
    return this.cycles.updateFinding(a, id, dto);
  }
}
