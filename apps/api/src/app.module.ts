import { Module } from "@nestjs/common";
import { AppointmentsModule } from "./appointments/appointments.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CasesModule } from "./cases/cases.module.js";
import { ClientsModule } from "./clients/clients.module.js";
import { CyclesModule } from "./cycles/cycles.module.js";
import { EmailModule } from "./email/email.module.js";
import { InvoicesModule } from "./invoices/invoices.module.js";
import { LeadsModule } from "./leads/leads.module.js";
import { PlatformModule } from "./platform/platform.module.js";
import { PortalModule } from "./portal/portal.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { StaffModule } from "./staff/staff.module.js";
import { WorkModule } from "./work/work.module.js";

@Module({
  imports: [PrismaModule, EmailModule, SettingsModule, AuthModule, LeadsModule, InvoicesModule, ClientsModule, CyclesModule, WorkModule, AppointmentsModule, PortalModule, PlatformModule, CasesModule, StaffModule],
})
export class AppModule {}
