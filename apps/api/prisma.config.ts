import path from "node:path";
import { defineConfig } from "prisma/config";

// One .env at the repo root serves both apps.
try {
  process.loadEnvFile("../../.env");
} catch {}

export default defineConfig({
  schema: path.join("prisma", "schema.prisma"),
  migrations: { path: path.join("prisma", "migrations") },
  datasource: { url: process.env.DATABASE_URL! },
});
