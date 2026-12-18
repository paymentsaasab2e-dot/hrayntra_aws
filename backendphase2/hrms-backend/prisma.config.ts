// Prisma 6 config. DATABASE_URL is only required at runtime / migrate;
// generate during Docker build may use a placeholder from ensure-hrms-module.
import "dotenv/config";
import { defineConfig } from "prisma/config";

const datasourceUrl =
  process.env.DATABASE_URL ||
  process.env.HRMS_DATABASE_URL ||
  "mongodb://127.0.0.1:27017/hrms_docker_build";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",
  datasource: {
    url: datasourceUrl,
  },
});
