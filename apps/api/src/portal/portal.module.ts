import { Module } from "@nestjs/common";
import { AppointmentsModule } from "../appointments/appointments.module.js";
import { CyclesModule } from "../cycles/cycles.module.js";
import { InvoicesModule } from "../invoices/invoices.module.js";
import { PortalController } from "./portal.controller.js";
import { PortalService } from "./portal.service.js";

@Module({ imports: [InvoicesModule, AppointmentsModule, CyclesModule], controllers: [PortalController], providers: [PortalService] })
export class PortalModule {}
