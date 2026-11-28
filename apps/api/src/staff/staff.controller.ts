import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { IsArray, IsISO8601, IsInt, IsNumber, IsOptional, IsString, ValidateIf } from "class-validator";
import { CurrentActor, type Actor } from "../auth/auth.guard.js";
import { CompetenceService } from "./competence.service.js";
import { PayoutsService } from "./payouts.service.js";

class GrantDto {
  @IsString() scheme!: string;
  @IsArray() @IsInt({ each: true }) iafCodes!: number[];
  @IsString() function!: string;
  @IsOptional() @IsString() basis?: string;
  @ValidateIf((o) => !!o.expiresAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) expiresAt?: string;
}

class WithdrawDto {
  @IsString() reason!: string;
}

class RecordDto {
  @IsString() kind!: string;
  @IsString() date!: string;
  @IsOptional() @IsString() title?: string;
  @ValidateIf((o) => !!o.expiresAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) expiresAt?: string;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() @IsNumber() hours?: number;
  @IsOptional() @IsString() scheme?: string;
  @IsOptional() @IsInt() iafCode?: number;
  @IsOptional() @IsString() outcome?: string;
  @IsOptional() @IsInt() rating?: number;
  @IsOptional() @IsString() assessorId?: string;
  @IsOptional() @IsString() auditEventId?: string;
  @IsOptional() @IsString() notes?: string;
}

@Controller("competence")
export class CompetenceController {
  constructor(private readonly competence: CompetenceService) {}

  @Get()
  register(@CurrentActor() a: Actor, @Query("scheme") scheme?: string, @Query("code") code?: string, @Query("fn") fn?: string) {
    return this.competence.register(a, { scheme, code: code ? Number(code) : undefined, fn });
  }

  @Get(":userId")
  person(@CurrentActor() a: Actor, @Param("userId") userId: string) {
    return this.competence.person(a, userId);
  }

  @Post(":userId/allocations")
  grant(@CurrentActor() a: Actor, @Param("userId") userId: string, @Body() dto: GrantDto) {
    return this.competence.grant(a, userId, dto);
  }

  @Post("allocations/:id/withdraw")
  withdraw(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: WithdrawDto) {
    return this.competence.withdraw(a, id, dto.reason);
  }

  @Post(":userId/records")
  @HttpCode(204)
  addRecord(@CurrentActor() a: Actor, @Param("userId") userId: string, @Body() dto: RecordDto) {
    return this.competence.addRecord(a, userId, dto);
  }

  @Post("records/:id/remove")
  removeRecord(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.competence.removeRecord(a, id);
  }
}

class RatesDto {
  @IsOptional() @IsNumber() auditDayRate?: number;
  @IsOptional() @IsNumber() reviewFee?: number;
  @IsOptional() @IsNumber() commissionPercent?: number;
}

class LineDto {
  @IsString() kind!: string;
  @IsString() description!: string;
  @IsNumber() amount!: number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsString() earnedAt?: string;
}

class EditLineDto {
  @IsOptional() @IsNumber() qty?: number;
  @IsOptional() @IsNumber() rate?: number;
  @IsOptional() @IsString() description?: string;
}

class AdvanceDto {
  @IsString() from!: string;
  @IsString() to!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) ids?: string[];
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() paidAt?: string;
  @IsOptional() @IsString() reason?: string;
}

@Controller("payouts")
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  register(@CurrentActor() a: Actor, @Query("status") status?: string) {
    return this.payouts.register(a, status);
  }

  @Get(":userId")
  statement(@CurrentActor() a: Actor, @Param("userId") userId: string) {
    return this.payouts.statement(a, userId);
  }

  @Put(":userId/rates")
  @HttpCode(204)
  rates(@CurrentActor() a: Actor, @Param("userId") userId: string, @Body() dto: RatesDto) {
    return this.payouts.saveRates(a, userId, dto);
  }

  @Post(":userId/lines")
  @HttpCode(204)
  addLine(@CurrentActor() a: Actor, @Param("userId") userId: string, @Body() dto: LineDto) {
    return this.payouts.addLine(a, userId, dto);
  }

  @Put("lines/:id")
  @HttpCode(204)
  editLine(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: EditLineDto) {
    return this.payouts.editLine(a, id, dto);
  }

  @Post(":userId/advance")
  advance(@CurrentActor() a: Actor, @Param("userId") userId: string, @Body() dto: AdvanceDto) {
    return this.payouts.advance(a, userId, dto);
  }
}
