import { Module } from "@nestjs/common";
import { CasesController, PortalCasesController, PublicCasesController } from "./cases.controller.js";
import { CasesService } from "./cases.service.js";

@Module({
  controllers: [CasesController, PortalCasesController, PublicCasesController],
  providers: [CasesService],
  exports: [CasesService],
})
export class CasesModule {}
