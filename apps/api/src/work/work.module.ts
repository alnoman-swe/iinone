import { Module } from "@nestjs/common";
import { CyclesModule } from "../cycles/cycles.module.js";
import { InvoicesModule } from "../invoices/invoices.module.js";
import { PipelineService } from "./pipeline.service.js";
import { WorkController } from "./work.controller.js";
import { WorkService } from "./work.service.js";

@Module({
  imports: [CyclesModule, InvoicesModule],
  controllers: [WorkController],
  providers: [WorkService, PipelineService],
})
export class WorkModule {}
