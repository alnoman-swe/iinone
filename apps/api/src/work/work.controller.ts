import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { IsArray, IsISO8601, IsIn, IsNumber, IsOptional, IsString, ValidateIf } from "class-validator";
import { ClientsAllowed, CurrentActor, type Actor } from "../auth/auth.guard.js";
import { PipelineService } from "./pipeline.service.js";
import { WorkService } from "./work.service.js";

class StageDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsNumber() probability?: number;
  @IsOptional() @IsString() pen?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() @IsString() mapsToState?: string;
  @IsOptional() @IsNumber() wipLimit?: number;
  @IsOptional() @IsNumber() staleAfter?: number;
  @IsOptional() @IsString() guidance?: string;
}

class LeadDto {
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsNumber() estimatedValue?: number;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() nextAction?: string;
  @ValidateIf((o) => !!o.nextActionAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) nextActionAt?: string;
  @IsOptional() @IsString() lostReason?: string;
  @IsOptional() @IsString() scopeStatement?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) standards?: string[];
  @IsOptional() @IsString() contactName?: string;
  @IsOptional() @IsString() contactEmail?: string;
  @IsOptional() @IsString() contactPhone?: string;
}

class MoveDto {
  @IsString() stageId!: string;
}

class ReorderDto {
  @IsIn(["up", "down"]) direction!: "up" | "down";
}

@Controller()
export class WorkController {
  constructor(
    private readonly work: WorkService,
    private readonly pipeline: PipelineService,
  ) {}

  @Get("work")
  board(@CurrentActor() a: Actor) {
    return this.work.board(a);
  }

  @Get("register")
  register(@CurrentActor() a: Actor) {
    return this.work.register(a);
  }

  @Get("audits")
  audits(@CurrentActor() a: Actor) {
    return this.work.audits(a);
  }

  @Get("findings")
  findings(@CurrentActor() a: Actor) {
    return this.work.findings(a);
  }

  @Get("reviews")
  reviews(@CurrentActor() a: Actor) {
    return this.work.reviews(a);
  }

  @Get("schedule")
  schedule(@CurrentActor() a: Actor) {
    return this.work.schedule(a);
  }

  /** Staff only: it searches across every client in the register. */
  @Get("search")
  search(@CurrentActor() a: Actor, @Query("q") q = "") {
    return this.work.search(a, q);
  }

  @ClientsAllowed()
  @Get("activity")
  feed(@CurrentActor() a: Actor, @Query("limit") limit?: string) {
    return this.work.feed(a, Math.min(200, Math.max(1, Number(limit) || 200)));
  }

  @ClientsAllowed()
  @Get("activity/unread")
  unread(@CurrentActor() a: Actor) {
    return this.work.unread(a).then((count) => ({ count }));
  }

  @ClientsAllowed()
  @Post("activity/seen")
  @HttpCode(204)
  seen(@CurrentActor() a: Actor) {
    return this.work.markSeen(a);
  }

  @Get("pipeline")
  pipelineBoard(@CurrentActor() a: Actor) {
    return this.pipeline.board(a);
  }

  @Post("pipeline/leads/:id/move")
  @HttpCode(204)
  moveLead(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: MoveDto) {
    return this.pipeline.moveLead(a, id, dto.stageId);
  }

  @Put("pipeline/leads/:id")
  @HttpCode(204)
  updateLead(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: LeadDto) {
    return this.pipeline.updateLead(a, id, dto);
  }

  @Post("pipeline/stages")
  createStage(@CurrentActor() a: Actor, @Body() dto: StageDto) {
    return this.pipeline.createStage(a, dto);
  }

  @Patch("pipeline/stages/:id")
  @HttpCode(204)
  updateStage(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: StageDto) {
    return this.pipeline.updateStage(a, id, dto);
  }

  @Post("pipeline/stages/:id/reorder")
  @HttpCode(204)
  reorderStage(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ReorderDto) {
    return this.pipeline.reorderStage(a, id, dto.direction);
  }

  @Post("pipeline/stages/:id/archive")
  @HttpCode(204)
  archiveStage(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.pipeline.archiveStage(a, id);
  }
}
