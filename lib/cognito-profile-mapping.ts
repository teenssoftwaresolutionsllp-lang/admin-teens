import { createHmac, randomUUID } from "node:crypto";

import { pool } from "./db";
import { verifyCognitoIdToken } from "./cognito-auth";

type MappingAssertion = {
  iss: "hrms-api";
  aud: "hrms-mapping-db";
  sub: string;
  email: string;
  email_verified: "true";
  migrated: "true";
  iat: number;
  exp: number;
  txid: string;
  jti: string;
  kid: number;
};

function createMappingSignature(payload: string): string {
  const keyHex = process.env.COGNITO_IDENTITY_HMAC_KEY;

  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error("Cognito identity signing configuration is unavailable.");
  }

  return createHmac("sha256", Buffer.from(keyHex, "hex"))
    .update(payload, "utf8")
    .digest("hex");
}

export async function ensureCognitoProfileMapping(idToken: string) {
  const verified = await verifyCognitoIdToken(idToken);

  if (!verified) {
    throw new Error("Unauthorized: invalid Cognito ID token.");
  }

  const claims = verified as unknown as Record<string, unknown>;

  const sub = claims.sub;
  const email = claims.email;
  const emailVerified = claims.email_verified;
  const migrated = claims["custom:hrms_migrated"];
  const tokenExpiry = claims.exp;

  if (
    typeof sub !== "string" ||
    !sub ||
    sub.length > 256 ||
    typeof email !== "string" ||
    !email.trim() ||
    email.length > 320 ||
    email.trim().length === 0 ||
    emailVerified !== true ||
    migrated !== "true" ||
    typeof tokenExpiry !== "number"
  ) {
    throw new Error("Cognito account is not eligible for HRMS profile mapping.");
  }

  const now = Math.floor(Date.now() / 1000);
  const assertionExpiry = Math.min(now + 60, tokenExpiry);

  if (assertionExpiry <= now) {
    throw new Error("Unauthorized: Cognito ID token has expired.");
  }

  const keyId = Number(
    process.env.COGNITO_IDENTITY_HMAC_KEY_ID ?? "1"
  );

  if (!Number.isInteger(keyId) || keyId < 1 || keyId > 32767) {
    throw new Error("Invalid Cognito identity signing key ID.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const txResult = await client.query<{ txid: string }>(
      "SELECT txid_current()::text AS txid"
    );

    const txid = txResult.rows[0]?.txid;

    if (!txid) {
      throw new Error("Could not establish database transaction identity.");
    }

    const assertion: MappingAssertion = {
      iss: "hrms-api",
      aud: "hrms-mapping-db",
      sub,
      email: email.trim(),
      email_verified: "true",
      migrated: "true",
      iat: now,
      exp: assertionExpiry,
      txid,
      jti: randomUUID(),
      kid: keyId,
    };

    const payload = JSON.stringify(assertion);
    const signature = createMappingSignature(payload);

    await client.query(
      `SELECT
         set_config('app.mapping_payload', $1, true),
         set_config('app.mapping_signature', $2, true)`,
      [payload, signature]
    );

    const result = await client.query<{ profile_id: string }>(
      "SELECT public.map_cognito_profile()::text AS profile_id"
    );

    const profileId = result.rows[0]?.profile_id;

    if (!profileId) {
      throw new Error("HRMS profile mapping could not be established.");
    }

    await client.query("COMMIT");

    return {
      profileId,
      email: email.trim(),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
