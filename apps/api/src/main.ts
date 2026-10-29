import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { setup } from "./setup.js";

// One .env at the repo root serves both apps.
try {
  process.loadEnvFile("../../.env");
} catch {}

// rawBody: payment webhooks verify signatures over the exact bytes sent.
const app = setup(await NestFactory.create(AppModule, { rawBody: true }));
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 4000);
