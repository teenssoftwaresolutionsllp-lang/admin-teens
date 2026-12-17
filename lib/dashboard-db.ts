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

export type DashboardReadParams = {
  attendanceDate: string;
  todayIndia: string;
  payrollMonth: number;
  payrollYear: number;
};

const globalForDashboardPg = globalThis as unknown as {
  dashboardPgPool?: Pool;
};

const dashboardDatabaseUrl = process.env.DASHBOARD_DATABASE_URL;

if (!dashboardDatabaseUrl) {
  throw new Error("DASHBOARD_DATABASE_URL is not configured.");
}

const caPath = path.join(
  process.cwd(),
  "certs",
  "ap-south-2-bundle.pem"
);

const dashboardPool =
  globalForDashboardPg.dashboardPgPool ??
  new Pool({
    connectionString: dashboardDatabaseUrl,
    ssl: {
      ca: fs.readFileSync(caPath, "utf8"),
      rejectUnauthorized: true,
    },
    max: 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDashboardPg.dashboardPgPool = dashboardPool;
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

export async function getDashboardReadData<T = Record<string, unknown>>(
  accessToken: string,
  params: DashboardReadParams
): Promise<T> {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(params.attendanceDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.todayIndia) ||
    !Number.isInteger(params.payrollMonth) ||
    params.payrollMonth < 1 ||
    params.payrollMonth > 12 ||
    !Number.isInteger(params.payrollYear) ||
    params.payrollYear < 2000 ||
    params.payrollYear > 2100
  ) {
    throw new Error("Invalid dashboard read parameters.");
  }

  const claims = await verifyCognitoAccessToken(accessToken);

  if (!claims || !claims.sub || typeof claims.exp !== "number") {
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

  const client = await dashboardPool.connect();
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

    const result = await client.query<{ data: T }>(
      `SELECT public.get_dashboard_read_data(
         $1::date,
         $2::date,
         $3::integer,
         $4::integer
       ) AS data`,
      [
        params.attendanceDate,
        params.todayIndia,
        params.payrollMonth,
        params.payrollYear,
      ]
    );

    const data = result.rows[0]?.data;

    if (!data || typeof data !== "object") {
      throw new Error("Dashboard data could not be loaded.");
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
