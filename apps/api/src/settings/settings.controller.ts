import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { IsArray, IsISO4217CurrencyCode, IsBoolean, IsISO8601, IsNumber, IsObject, IsOptional, IsString, ValidateIf } from "class-validator";
import type { FormSchema } from "@iinone/core/forms";
import { CurrentActor, type Actor } from "../auth/auth.guard.js";
import { SettingsAdminService } from "./admin.service.js";

class IdentityDto {
  @IsOptional() @IsString() legalName?: string;
  @IsOptional() @IsString() tradingName?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() taxRegNo?: string;
  @IsOptional() @IsString() companyRegNo?: string;
  @IsOptional() @IsString() accreditationBody?: string;
  @IsOptional() @IsString() accreditationNo?: string;
  @IsOptional() @IsString() timeZone?: string;
}

class BillingDto {
  @IsOptional() @IsISO4217CurrencyCode() baseCurrency?: string;
  @IsOptional() @IsString() invoicePrefix?: string;
  @IsOptional() @IsNumber() paymentTermsDays?: number;
  @IsOptional() @IsString() remitTo?: string;
  @IsOptional() @IsArray() @IsNumber({}, { each: true }) offsets?: number[];
}

class FeesDto {
  @IsNumber() dayRate!: number;
  @IsOptional() @IsNumber() travelDayRate?: number;
  @IsOptional() @IsNumber() travelDaysPerVisit?: number;
  @IsOptional() @IsNumber() expensesPerVisit?: number;
  @IsOptional() @IsNumber() annualFee?: number;
  @IsOptional() @IsNumber() applicationFee?: number;
  @IsOptional() @IsNumber() certificateFee?: number;
  @IsOptional() @IsNumber() annualIncreasePercent?: number;
}

class WorkflowDto {
  @IsOptional() @IsNumber() majorNcDays?: number;
  @IsOptional() @IsNumber() minorNcDays?: number;
  @IsOptional() @IsNumber() proposalValidDays?: number;
  @IsOptional() @IsBoolean() notifyStaff?: boolean;
  @IsOptional() @IsNumber() witnessIntervalMonths?: number;
  @IsOptional() @IsNumber() evaluationIntervalMonths?: number;
}

class BandsDto {
  @IsOptional() @IsString() bandOverrides?: string;
  @IsOptional() @IsString() notes?: string;
}

class SignOffDto {
  @IsString() controlledCopy!: string;
}

class PersonDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) roles?: string[];
  @IsOptional() @IsString() organizationId?: string;
  @IsOptional() @IsString() timeZone?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) competences?: string[];
}

class DeclarationDto {
  @IsString() organizationId!: string;
  @IsString() reason!: string;
  @IsOptional() @IsString() detail?: string;
  @ValidateIf((o) => !!o.expiresAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) expiresAt?: string;
}

class TemplateDto {
  @IsObject() schema!: FormSchema;
  @IsString() name!: string;
}

class NewTemplateDto {
  @IsString() name!: string;
  @IsOptional() @IsString() category?: string;
}

@Controller("settings")
export class SettingsController {
  constructor(private readonly admin: SettingsAdminService) {}

  @Get("body")
  body(@CurrentActor() a: Actor) {
    return this.admin.body(a);
  }

  @Put("identity")
  @HttpCode(204)
  identity(@CurrentActor() a: Actor, @Body() dto: IdentityDto) {
    return this.admin.saveIdentity(a, { ...dto });
  }

  @Put("billing")
  @HttpCode(204)
  billing(@CurrentActor() a: Actor, @Body() dto: BillingDto) {
    return this.admin.saveBilling(a, dto);
  }

  @Put("workflow")
  @HttpCode(204)
  workflow(@CurrentActor() a: Actor, @Body() dto: WorkflowDto) {
    return this.admin.saveWorkflow(a, dto);
  }

  @Get("fees")
  fees(@CurrentActor() a: Actor) {
    return this.admin.fees(a);
  }

  @Put("fees")
  @HttpCode(204)
  saveFees(@CurrentActor() a: Actor, @Body() dto: FeesDto) {
    return this.admin.saveFees(a, { ...dto });
  }

  @Get("schemes")
  schemes(@CurrentActor() a: Actor) {
    return this.admin.schemes(a);
  }

  @Get("schemes/:scheme")
  scheme(@CurrentActor() a: Actor, @Param("scheme") scheme: string) {
    return this.admin.scheme(a, scheme);
  }

  @Put("schemes/:scheme")
  @HttpCode(204)
  saveBands(@CurrentActor() a: Actor, @Param("scheme") scheme: string, @Body() dto: BandsDto) {
    return this.admin.saveBands(a, scheme, dto.bandOverrides ?? "", dto.notes ?? "");
  }

  @Post("schemes/:scheme/sign-off")
  @HttpCode(204)
  signOff(@CurrentActor() a: Actor, @Param("scheme") scheme: string, @Body() dto: SignOffDto) {
    return this.admin.signOff(a, scheme, dto.controlledCopy);
  }

  @Delete("schemes/:scheme/sign-off")
  @HttpCode(204)
  revoke(@CurrentActor() a: Actor, @Param("scheme") scheme: string) {
    return this.admin.revokeSignOff(a, scheme);
  }

  @Get("people")
  people(@CurrentActor() a: Actor) {
    return this.admin.people(a);
  }

  @Post("people")
  createUser(@CurrentActor() a: Actor, @Body() dto: PersonDto) {
    return this.admin.createUser(a, dto);
  }

  @Get("people/:id")
  person(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.admin.person(a, id);
  }

  @Put("people/:id")
  @HttpCode(204)
  updateUser(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: PersonDto) {
    return this.admin.updateUser(a, id, dto);
  }

  @Delete("people/:id")
  @HttpCode(204)
  deleteUser(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.admin.deleteUser(a, id);
  }

  @Post("people/:id/invite")
  @HttpCode(204)
  resendInvite(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.admin.resendInvite(a, id);
  }

  @Post("people/:id/declarations")
  @HttpCode(204)
  addDeclaration(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: DeclarationDto) {
    return this.admin.addDeclaration(a, { userId: id, ...dto });
  }

  @Delete("declarations/:id")
  @HttpCode(204)
  removeDeclaration(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.admin.removeDeclaration(a, id);
  }

  @Get("templates")
  templates(@CurrentActor() a: Actor) {
    return this.admin.templates(a);
  }

  @Post("templates")
  createTemplate(@CurrentActor() a: Actor, @Body() dto: NewTemplateDto) {
    return this.admin.createTemplate(a, dto.name, dto.category);
  }

  @Get("templates/:key")
  template(@CurrentActor() a: Actor, @Param("key") key: string) {
    return this.admin.template(a, key);
  }

  @Put("templates/:key")
  @HttpCode(204)
  saveTemplate(@CurrentActor() a: Actor, @Param("key") key: string, @Body() dto: TemplateDto) {
    return this.admin.saveTemplate(a, key, dto.schema, dto.name);
  }

  @Post("templates/:key/duplicate")
  duplicate(@CurrentActor() a: Actor, @Param("key") key: string) {
    return this.admin.duplicateTemplate(a, key);
  }

  @Post("templates/:key/archive")
  @HttpCode(204)
  archive(@CurrentActor() a: Actor, @Param("key") key: string) {
    return this.admin.archiveTemplate(a, key);
  }
}
