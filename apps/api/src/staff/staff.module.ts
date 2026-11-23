import { Module } from "@nestjs/common";
import { CompetenceController, PayoutsController } from "./staff.controller.js";
import { CompetenceService } from "./competence.service.js";
import { PayoutsService } from "./payouts.service.js";

/** The body's own people: their competence, and what they are paid. */
@Module({
  controllers: [CompetenceController, PayoutsController],
  providers: [CompetenceService, PayoutsService],
})
export class StaffModule {}
