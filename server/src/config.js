import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const jwtSecret = process.env.JWT_SECRET ?? "dev-secret";
if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || jwtSecret === "dev-secret" || jwtSecret === "change-me-before-production")) {
  throw new Error("FATAL: JWT_SECRET must be set to a strong secret in production.");
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  host: process.env.HOST ?? "0.0.0.0",
  databaseUrl: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/gree_app",
  jwtSecret,
  clientOrigin: (process.env.CLIENT_ORIGIN ?? "http://localhost:5173,http://localhost:4173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
};
