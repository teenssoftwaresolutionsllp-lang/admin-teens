import { createHmac } from "node:crypto";
import {
  ConfirmForgotPasswordCommand,
  ForgotPasswordCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { cognitoClient } from "@/lib/cognito-client";

function credentials(username: string) {
  const clientId = process.env.COGNITO_CLIENT_ID;
  const clientSecret = process.env.COGNITO_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Cognito client configuration is missing.");
  }
  const secretHash = createHmac("sha256", clientSecret)
    .update(username + clientId)
    .digest("base64");
  return { clientId, secretHash };
}

export async function requestCognitoPasswordReset(email: string) {
  const username = email.trim().toLowerCase();
  const { clientId, secretHash } = credentials(username);
  return cognitoClient.send(new ForgotPasswordCommand({
    ClientId: clientId,
    Username: username,
    SecretHash: secretHash,
  }));
}

export async function confirmCognitoPasswordReset(
  email: string,
  confirmationCode: string,
  newPassword: string,
) {
  const username = email.trim().toLowerCase();
  const { clientId, secretHash } = credentials(username);
  return cognitoClient.send(new ConfirmForgotPasswordCommand({
    ClientId: clientId,
    Username: username,
    ConfirmationCode: confirmationCode.trim(),
    Password: newPassword,
    SecretHash: secretHash,
  }));
}
