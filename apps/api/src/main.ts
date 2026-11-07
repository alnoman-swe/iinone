import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { setup } from "./setup.js";
import { SESSION_COOKIE } from "./auth/auth.guard.js";

// One .env at the repo root serves both apps.
try {
  process.loadEnvFile("../../.env");
} catch {}

// rawBody: payment webhooks verify signatures over the exact bytes sent.
const app = setup(await NestFactory.create(AppModule, { rawBody: true }));
app.enableShutdownHooks();

// API docs at /api/docs, dev only: production should not advertise its routes.
if (process.env.NODE_ENV !== "production") {
  const { SwaggerModule, DocumentBuilder } = await import("@nestjs/swagger");
  const config = new DocumentBuilder().setTitle("iinone API").addCookieAuth(SESSION_COOKIE).build();
  SwaggerModule.setup("api/docs", app, () => SwaggerModule.createDocument(app, config));
}

await app.listen(process.env.PORT ?? 4000);
