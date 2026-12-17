import { createHmac } from "node:crypto";
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  ChangePasswordCommand,
  RespondToAuthChallengeCommand,
  AuthFlowType,
} from "@aws-sdk/client-cognito-identity-provider";

const region = process.env.AWS_REGION || "ap-south-2";

export const cognitoClient = new CognitoIdentityProviderClient({
  region,
});

function getClientCredentials(username: string) {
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

export async function authenticateWithCognito(
  email: string,
  password: string,
) {
  const { clientId, secretHash } = getClientCredentials(email);

  const command = new InitiateAuthCommand({
    AuthFlow: AuthFlowType.USER_PASSWORD_AUTH,
    ClientId: clientId,
    AuthParameters: {
      USERNAME: email,
      PASSWORD: password,
      SECRET_HASH: secretHash,
    },
  });

  return cognitoClient.send(command);
}

export async function changeCognitoPassword(
  accessToken: string,
  previousPassword: string,
  proposedPassword: string,
) {
  const command = new ChangePasswordCommand({
    AccessToken: accessToken,
    PreviousPassword: previousPassword,
    ProposedPassword: proposedPassword,
  });

  return cognitoClient.send(command);
}

export async function completeNewPasswordChallenge(
  email: string,
  newPassword: string,
  session: string,
) {
  const { clientId, secretHash } = getClientCredentials(email);

  const command = new RespondToAuthChallengeCommand({
    ClientId: clientId,
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: session,
    ChallengeResponses: {
      USERNAME: email,
      NEW_PASSWORD: newPassword,
      SECRET_HASH: secretHash,
    },
  });

  return cognitoClient.send(command);
}

export async function refreshCognitoSession(
  refreshToken: string,
  username: string,
) {
  const { clientId, secretHash } = getClientCredentials(username);

  const command = new InitiateAuthCommand({
    AuthFlow: AuthFlowType.REFRESH_TOKEN_AUTH,
    ClientId: clientId,
    AuthParameters: {
      REFRESH_TOKEN: refreshToken,
      SECRET_HASH: secretHash,
    },
  });

  return cognitoClient.send(command);
}
