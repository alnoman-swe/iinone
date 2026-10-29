import { Module } from "@nestjs/common";
import { LeadsModule } from "../leads/leads.module.js";
import { AppointmentsController, PublicController } from "./appointments.controller.js";
import { AppointmentsService } from "./appointments.service.js";

@Module({
  imports: [LeadsModule],
  controllers: [AppointmentsController, PublicController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
