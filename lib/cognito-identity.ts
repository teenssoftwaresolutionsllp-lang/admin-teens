import { createHmac, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

import { pool } from "./db";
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

type TransactionCallback<T> = (
  client: PoolClient,
  actorId: string
) => Promise<T>;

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

export async function withCognitoTransaction<T>(
  accessToken: string,
  callback: TransactionCallback<T>
): Promise<T> {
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

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Assign a PostgreSQL transaction ID before signing the assertion.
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

    // Transaction-local settings: automatically cleared at COMMIT/ROLLBACK.
    await client.query(
      `SELECT
         set_config('app.identity_payload', $1, true),
         set_config('app.identity_signature', $2, true)`,
      [payload, signature]
    );

    // PostgreSQL verifies the signed identity and resolves profiles.id.
    const identityResult = await client.query<{ actor_id: string }>(
      "SELECT public.app_current_actor_id()::text AS actor_id"
    );

    const actorId = identityResult.rows[0]?.actor_id;

    if (!actorId) {
      throw new Error("HRMS profile identity could not be resolved.");
    }

    const result = await callback(client, actorId);

    await client.query("COMMIT");

    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
