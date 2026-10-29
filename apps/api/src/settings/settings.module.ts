import { Global, Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { SettingsAdminService } from "./admin.service.js";
import { SettingsController } from "./settings.controller.js";
import { SettingsService } from "./settings.service.js";

@Global()
@Module({
  imports: [AuthModule],
  controllers: [SettingsController],
  providers: [SettingsService, SettingsAdminService],
  exports: [SettingsService],
})
export class SettingsModule {}
