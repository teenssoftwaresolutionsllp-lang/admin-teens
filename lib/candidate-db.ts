import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";

const globalForCandidatePg = globalThis as unknown as {
  candidatePgPool?: Pool;
};

let localCandidatePool: Pool | undefined;

export function getCandidatePool(): Pool {
  if (localCandidatePool) {
    return localCandidatePool;
  }

  if (globalForCandidatePg.candidatePgPool) {
    localCandidatePool = globalForCandidatePg.candidatePgPool;
    return localCandidatePool;
  }

  const candidateDatabaseUrl = process.env.CANDIDATE_DATABASE_URL;

  if (!candidateDatabaseUrl) {
    throw new Error(
      "CANDIDATE_DATABASE_URL is required for candidate database access."
    );
  }

  const caPath = path.join(
    process.cwd(),
    "certs",
    "ap-south-2-bundle.pem"
  );

  localCandidatePool = new Pool({
    connectionString: candidateDatabaseUrl,
    ssl: {
      ca: fs.readFileSync(caPath, "utf8"),
      rejectUnauthorized: true,
    },
    max: 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  if (process.env.NODE_ENV !== "production") {
    globalForCandidatePg.candidatePgPool = localCandidatePool;
  }

  return localCandidatePool;
}
