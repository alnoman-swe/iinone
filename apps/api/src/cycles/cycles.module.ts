import { Module } from "@nestjs/common";
import { ClientsModule } from "../clients/clients.module.js";
import { InvoicesModule } from "../invoices/invoices.module.js";
import { LeadsModule } from "../leads/leads.module.js";
import { CycleRecordsController, CyclesController } from "./cycles.controller.js";
import { CyclesService } from "./cycles.service.js";
import { Sweeps } from "./sweeps.js";

@Module({
  imports: [ClientsModule, InvoicesModule, LeadsModule],
  controllers: [CyclesController, CycleRecordsController],
  providers: [CyclesService, Sweeps],
  exports: [CyclesService],
})
export class CyclesModule {}
