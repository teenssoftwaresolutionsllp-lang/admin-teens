
import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";

const globalForPg = globalThis as unknown as {
  pgPool?: Pool;
};

const caPath = path.join(
  process.cwd(),
  "certs",
  "ap-south-2-bundle.pem"
);

export const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
      ca: fs.readFileSync(caPath, "utf8"),
      rejectUnauthorized: true,
    },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForPg.pgPool = pool;
}
