import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Req, Res, type RawBodyRequest } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsArray, IsISO8601, IsNumber, IsOptional, IsString, ValidateIf, ValidateNested } from "class-validator";
import type { Request, Response } from "express";
import { ClientsAllowed, CurrentActor, Public, type Actor } from "../auth/auth.guard.js";
import { InvoicesService } from "./invoices.service.js";

class LineDto {
  @IsString() label!: string;
  @IsNumber() qty!: number;
  @IsNumber() unit!: number;
  @IsNumber() taxRate!: number;
}

class InvoiceEditDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() @IsNumber() fxRate?: number;
  @IsOptional() @IsNumber() defaultTaxRate?: number;
  @IsOptional() @IsString() defaultTaxLabel?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => LineDto) lines!: LineDto[];
}

class VoidDto {
  @IsOptional() @IsString() reason?: string;
}

class PaymentDto {
  @IsNumber() amount!: number;
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() reference?: string;
  @ValidateIf((o) => !!o.receivedAt) @IsISO8601({ strict: true }, { message: "Enter a real date." }) receivedAt?: string;
}

@Controller()
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get("invoices")
  register(@CurrentActor() a: Actor) {
    return this.invoices.register(a);
  }

  @Get("invoices/outbox")
  outbox(@CurrentActor() a: Actor) {
    return this.invoices.outbox(a);
  }

  @Post("invoices/dunning")
  runDunning(@CurrentActor() a: Actor) {
    return this.invoices.runDunning(a);
  }

  @Get("cycles/:id/invoices")
  forCycle(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.forCycle(a, id);
  }

  @Post("cycles/:id/invoices")
  create(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.create(a, id);
  }

  @Post("cycles/:id/invoices/generate")
  generate(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.generate(a, id);
  }

  @Get("invoices/:id")
  detail(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.detail(a, id);
  }

  @ClientsAllowed()
  @Get("invoices/:id/pdf")
  async pdf(@CurrentActor() a: Actor, @Param("id") id: string, @Res() res: Response) {
    const { filename, content } = await this.invoices.pdf(a, id);
    res
      .type("application/pdf")
      .set("Content-Disposition", `inline; filename="${filename}"`)
      .set("Cache-Control", "no-store")
      .send(content);
  }

  @Put("invoices/:id")
  save(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: InvoiceEditDto) {
    return this.invoices.save(a, id, dto);
  }

  @Post("invoices/:id/issue")
  issue(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.issue(a, id);
  }

  @Post("invoices/:id/void")
  void(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: VoidDto) {
    return this.invoices.void(a, id, dto.reason ?? "");
  }

  @Post("invoices/:id/credit-note")
  creditNote(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.creditNote(a, id);
  }

  @Post("invoices/:id/payments")
  recordPayment(@CurrentActor() a: Actor, @Param("id") id: string, @Body() dto: PaymentDto) {
    return this.invoices.recordPayment(a, id, dto);
  }

  @Delete("payments/:id")
  deletePayment(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.deletePayment(a, id);
  }

  @Post("invoices/:id/email")
  email(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.emailInvoice(a, id);
  }

  @Post("emails/:id/resend")
  resend(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.resendEmail(a, id);
  }

  @Post("invoices/:id/intent")
  intent(@CurrentActor() a: Actor, @Param("id") id: string) {
    return this.invoices.createPaymentIntent(a, id);
  }
}

/** No session on either: the pay token, or the provider's signature, is the authorisation. */
@Public()
@Controller()
export class PaymentsPublicController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get("pay/:slug/:token")
  page(@Param("slug") slug: string, @Param("token") token: string) {
    return this.invoices.payPage(slug, token);
  }

  @Post("pay/:slug/:token/settle")
  settle(@Param("slug") slug: string, @Param("token") token: string) {
    return this.invoices.settleByToken(slug, token);
  }

  @Post("webhooks/:provider")
  @HttpCode(200)
  async webhook(
    @Param("provider") key: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers("stripe-signature") stripeSig: string | undefined,
    @Headers("x-signature") sig: string | undefined,
    @Res() res: Response,
  ) {
    const [status, text] = await this.invoices.webhook(key, req.rawBody?.toString("utf8") ?? "", stripeSig ?? sig ?? null);
    res.status(status).type("text/plain").send(text);
  }
}
