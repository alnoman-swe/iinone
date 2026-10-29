import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module.js";

// One .env at the repo root serves both apps.
try {
  process.loadEnvFile("../../.env");
} catch {}

const app = await NestFactory.create(AppModule);
// Reached only through the web app's /api rewrite, so no CORS: one origin, first-party cookie.
app.setGlobalPrefix("api");
app.use(cookieParser());
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 4000);
