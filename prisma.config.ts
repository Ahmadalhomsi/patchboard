import { defineConfig } from "prisma/config";

// Load a local .env file when present (development). In Docker/Coolify the
// variables come from the environment and there is no .env file.
try {
  process.loadEnvFile();
} catch {
  // no .env file: fine
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // process.env (not env()) so `prisma generate` works without a database.
    url: process.env.DATABASE_URL ?? "",
  },
});
