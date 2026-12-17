import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";

import { verifyCognitoAccessToken } from "./cognito-auth";

type IdentityAssertion = {
  iss: "hrms-api";
  aud: "hrms-db";
  sub: string;
  iat: number;
  exp: number;
  txid: string;
  jti: string;
  kid: number;
};

export interface TeamMemberRow {
  id: string;
  employee_id: string;
  first_name: string;
  last_name: string;
  designation: string | null;
  status: string;
  reporting_manager: string | null;
}

export interface AttendanceRow {
  employee_id: string;
  status: string;
  check_in_time: string | null;
  check_out_time: string | null;
  total_hours: number | null;
  work_mode: string | null;
}

export interface LeaveRow {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  total_days: number;
  reason: string;
  created_at: string;
}

export interface TeamReportReadData {
  authorized: boolean;
  employee?: TeamMemberRow;
  team?: TeamMemberRow[];
  attendanceRows?: AttendanceRow[];
  pendingLeaves?: LeaveRow[];
  approvedLeavesToday?: LeaveRow[];
}

const globalForTeamReportPg = globalThis as unknown as {
  teamReportPgPool?: Pool;
};

const databaseUrl = process.env.DASHBOARD_DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DASHBOARD_DATABASE_URL is not configured.");
}

const caPath = path.join(
  process.cwd(),
  "certs",
  "ap-south-2-bundle.pem"
);

const teamReportPool =
  globalForTeamReportPg.teamReportPgPool ??
  new Pool({
    connectionString: databaseUrl,
    ssl: {
      ca: fs.readFileSync(caPath, "utf8"),
      rejectUnauthorized: true,
    },
    max: 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForTeamReportPg.teamReportPgPool = teamReportPool;
}

function createIdentitySignature(payload: string): string {
  const keyHex = process.env.COGNITO_IDENTITY_HMAC_KEY;

  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error(
      "Cognito identity HMAC key must be configured as 64 hexadecimal characters."
    );
  }

  return createHmac("sha256", Buffer.from(keyHex, "hex"))
    .update(payload, "utf8")
    .digest("hex");
}

export async function getTeamReportReadData(
  accessToken: string,
  todayIndia: string
): Promise<TeamReportReadData> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIndia)) {
    throw new Error("Invalid Team Report date.");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims?.sub || typeof claims.exp !== "number") {
    throw new Error("Unauthorized: invalid Cognito access token.");
  }

  const now = Math.floor(Date.now() / 1000);
  const assertionExpiry = Math.min(now + 60, claims.exp);

  if (assertionExpiry <= now) {
    throw new Error("Unauthorized: Cognito access token has expired.");
  }

  const keyId = Number(
    process.env.COGNITO_IDENTITY_HMAC_KEY_ID ?? "1"
  );

  if (!Number.isInteger(keyId) || keyId < 1 || keyId > 32767) {
    throw new Error("Invalid Cognito identity HMAC key ID.");
  }

  const client = await teamReportPool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    const txResult = await client.query<{ txid: string }>(
      "SELECT txid_current()::text AS txid"
    );

    const txid = txResult.rows[0]?.txid;

    if (!txid) {
      throw new Error("Could not establish database transaction identity.");
    }

    const assertion: IdentityAssertion = {
      iss: "hrms-api",
      aud: "hrms-db",
      sub: claims.sub,
      iat: now,
      exp: assertionExpiry,
      txid,
      jti: randomUUID(),
      kid: keyId,
    };

    const payload = JSON.stringify(assertion);
    const signature = createIdentitySignature(payload);

    await client.query(
      `SELECT
         set_config('app.identity_payload', $1, true),
         set_config('app.identity_signature', $2, true)`,
      [payload, signature]
    );

    const result = await client.query<{ data: TeamReportReadData }>(
      `SELECT public.get_team_report_read_data($1::date) AS data`,
      [todayIndia]
    );

    const data = result.rows[0]?.data;

    if (!data || typeof data !== "object") {
      throw new Error("Team Report data could not be loaded.");
    }

    await client.query("COMMIT");
    transactionStarted = false;

    return data;
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => undefined);
    }

    throw error;
  } finally {
    client.release();
  }
}
