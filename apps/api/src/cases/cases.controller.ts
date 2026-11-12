import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString } from "class-validator";
import { CASE_KINDS } from "@iinone/core/cases";
import { ClientsAllowed, CurrentActor, Public, type Actor } from "../auth/auth.guard.js";
import { CasesService } from "./cases.service.js";

class NewCaseDto {
  @IsIn(Object.keys(CASE_KINDS)) kind!: string;
  @IsString() subject!: string;
  @IsString() description!: string;
  @IsOptional() @IsString() raisedByName?: string;
  @IsOptional() @IsString() raisedByEmail?: string;
  @IsOptional() @IsString() cycleId?: string;
  @IsOptional() @IsString() organizationId?: string;
  @IsOptional() @IsBoolean() aboutClient?: boolean;
}

class PublicCaseDto extends NewCaseDto {
  @IsOptional() @IsString() organizationName?: string;
  @IsOptional() @IsString() certificateNumber?: string;
}

class PortalCaseDto {
  @IsIn(Object.keys(CASE_KINDS)) kind!: string;
  @IsString() subject!: string;
  @IsString() description!: string;
}

class ValidateDto {
  @IsBoolean() valid!: boolean;
  @IsOptional() @IsString() handlerId?: string;
  @IsOptional() @IsBoolean() aboutClient?: boolean;
  @IsOptional() @IsString() subjectUserId?: string;
  @IsOptional() @IsString() note?: string;
}

class UpdateDto {
  @IsOptional() @IsString() investigation?: string;
  @IsOptional() @IsString() message?: string;
  @IsOptional() @IsBoolean() notify?: boolean;
}

class ReferDto {
  @IsOptional() @IsString() message?: string;
}

class DecideDto {
  @IsIn(["UPHELD", "PARTLY_UPHELD", "NOT_UPHELD"]) outcome!: string;
  @IsString() decision!: string;
  @IsOptional() @IsString() correctiveAction?: string;
  @IsOptional() @IsString() publicDisclosure?: string;
}

class CloseDto {
  @IsOptional() @IsString() correctiveAction?: string;
  @IsOptional() @IsString() publicDisclosure?: string;
  @IsOptional() @IsString() note?: string;
}

class LinkDto {
  @IsOptional() @IsString() cycleId?: string;
}

/** The register, for staff. Every rule is in CasesService and @iinone/core/cases. */
@Controller("cases")
export class CasesController {
  constructor(private readonly cases: CasesService) {}

  @Get()
  list(@CurrentActor() a: Actor, @Query("status") status?: string, @Query("kind") kind?: string) {
    return this.cases.list(a, { status, kind });
  }

  @Post()
  create(@CurrentActor() a: Actor, @Body() dto: NewCaseDto) {
    return this.cases.create(a, dto);
  }

  @Get("cycle/:cycleId")
  forCycle(@CurrentActor() a: Actor, @Param("cycleId") cycleId: string) {
    return this.cases.forCycle(a, cycleId);
  }

  @Get(":id")
  one(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.cases.one(a, id);
  }

  @Post(":id/validate")
  validate(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ValidateDto) {
    return this.cases.validate(a, id, dto);
  }

  @Post(":id/update")
  update(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: UpdateDto) {
    return this.cases.update(a, id, dto);
  }

  @Post(":id/refer")
  refer(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: ReferDto) {
    return this.cases.refer(a, id, dto);
  }

  @Post(":id/decide")
  decide(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: DecideDto) {
    return this.cases.decide(a, id, dto);
  }

  @Post(":id/close")
  close(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: CloseDto) {
    return this.cases.close(a, id, dto);
  }

  @Post(":id/link")
  link(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: LinkDto) {
    return this.cases.link(a, id, dto);
  }
}

@ClientsAllowed()
@Controller("portal/cycles/:cycleId/cases")
export class PortalCasesController {
  constructor(private readonly cases: CasesService) {}

  @Get()
  list(@CurrentActor() a: Actor, @Param("cycleId") cycleId: string) {
    return this.cases.portalList(a, cycleId);
  }

  @Post()
  create(@CurrentActor() a: Actor, @Param("cycleId") cycleId: string, @Body() dto: PortalCaseDto) {
    return this.cases.portalCreate(a, cycleId, dto);
  }
}

/** No account needed: anyone may complain or appeal (ISO 17021-1 §9.7, §9.8). */
@Public()
@Controller("public/:body/cases")
export class PublicCasesController {
  constructor(private readonly cases: CasesService) {}

  @Post()
  create(@Param("body") body: string, @Body() dto: PublicCaseDto) {
    return this.cases.publicCreate(body, dto);
  }
}
