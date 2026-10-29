import { ArgumentsHost, Catch, INestApplication, NotFoundException, ValidationPipe } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import cookieParser from "cookie-parser";
import { Prisma } from "./generated/prisma/client.js";

/**
 * A row that is missing — or belongs to another tenant, which the scoped client
 * makes look the same — is a 404, not a 500.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
class PrismaNotFoundFilter extends BaseExceptionFilter {
  catch(e: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    super.catch(e.code === "P2025" ? new NotFoundException() : e, host);
  }
}

/** Shared by main.ts and the e2e tests, so tests run the real pipeline. */
export function setup(app: INestApplication) {
  // Reached only through the web app's /api rewrite, so no CORS: one origin, first-party cookie.
  app.setGlobalPrefix("api");
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new PrismaNotFoundFilter(app.getHttpAdapter()));
  return app;
}
