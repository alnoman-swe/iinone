import { Controller, Get } from "@nestjs/common";
import { CurrentActor, type Actor } from "../auth/auth.guard.js";
import { ClientsService } from "./clients.service.js";

@Controller("clients")
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.clients.list(actor.bodyId);
  }
}
