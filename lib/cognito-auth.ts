import { CognitoJwtVerifier } from "aws-jwt-verify";

function getCognitoAccessVerifier() {
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  const clientId = process.env.COGNITO_CLIENT_ID;

  if (!userPoolId || !clientId) {
    throw new Error("Cognito authentication configuration is missing.");
  }

  return CognitoJwtVerifier.create({
    userPoolId,
    tokenUse: "access",
    clientId,
  });
}

function getCognitoIdVerifier() {
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  const clientId = process.env.COGNITO_CLIENT_ID;

  if (!userPoolId || !clientId) {
    throw new Error("Cognito authentication configuration is missing.");
  }

  return CognitoJwtVerifier.create({
    userPoolId,
    tokenUse: "id",
    clientId,
  });
}

let accessVerifier: ReturnType<typeof getCognitoAccessVerifier> | undefined;
let idVerifier: ReturnType<typeof getCognitoIdVerifier> | undefined;

export async function verifyCognitoAccessToken(token: string) {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 16384
  ) {
    return null;
  }

  try {
    accessVerifier ??= getCognitoAccessVerifier();
    return await accessVerifier.verify(token);
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("[COGNITO ACCESS TOKEN VERIFY FAILED]", errorName);
    return null;
  }
}

export async function verifyCognitoIdToken(token: string) {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 16384
  ) {
    return null;
  }

  try {
    idVerifier ??= getCognitoIdVerifier();
    return await idVerifier.verify(token);
  } catch {
    return null;
  }
}
