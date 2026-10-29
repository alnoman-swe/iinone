import { Module } from "@nestjs/common";
import { InvoicesController, PaymentsPublicController } from "./invoices.controller.js";
import { InvoicesService } from "./invoices.service.js";

@Module({
  controllers: [InvoicesController, PaymentsPublicController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
