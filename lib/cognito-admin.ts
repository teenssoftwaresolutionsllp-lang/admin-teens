import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";

const client = new CognitoIdentityProviderClient({
  region: process.env.AWS_REGION || "ap-south-2",
});

function getPoolId(): string {
  const poolId = process.env.COGNITO_USER_POOL_ID;
  if (!poolId) throw new Error("COGNITO_USER_POOL_ID is not configured.");
  return poolId;
}

async function findMatchingHrmsUser(email: string): Promise<boolean> {
  const user = await client.send(
    new AdminGetUserCommand({
      UserPoolId: getPoolId(),
      Username: email,
    })
  );

  const attributes = Object.fromEntries(
    (user.UserAttributes || []).map((item) => [item.Name, item.Value])
  );

  if (
    attributes.email?.trim().toLowerCase() !== email ||
    attributes.email_verified !== "true" ||
    attributes["custom:hrms_migrated"] !== "true"
  ) {
    throw new Error(
      "A Cognito account exists but is not a verified HRMS migration account. Manual reconciliation is required."
    );
  }

  if (user.Enabled === false) {
    throw new Error(
      "The matching Cognito account is disabled. Manual reconciliation is required."
    );
  }

  return true;
}

async function setTemporaryPassword(
  email: string,
  temporaryPassword: string
): Promise<void> {
  await client.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: getPoolId(),
      Username: email,
      Password: temporaryPassword,
      Permanent: false,
    })
  );
}

export async function createHrmsCognitoEmployee(input: {
  email: string;
  temporaryPassword: string;
  fullName: string;
}): Promise<{ username: string; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();

  if (!email || !input.temporaryPassword || !fullName) {
    throw new Error("Employee Cognito account details are incomplete.");
  }

  const poolId = getPoolId();

  try {
    await findMatchingHrmsUser(email);
    await setTemporaryPassword(email, input.temporaryPassword);
    return { username: email, created: false };
  } catch (error) {
    if ((error as { name?: string })?.name !== "UserNotFoundException") {
      throw error;
    }
  }

  try {
    await client.send(
      new AdminCreateUserCommand({
        UserPoolId: poolId,
        Username: email,
        TemporaryPassword: input.temporaryPassword,
        MessageAction: "SUPPRESS",
        UserAttributes: [
          { Name: "email", Value: email },
          { Name: "email_verified", Value: "true" },
          { Name: "name", Value: fullName },
          { Name: "custom:hrms_migrated", Value: "true" },
        ],
      })
    );

    return { username: email, created: true };
  } catch (error) {
    if ((error as { name?: string })?.name === "UsernameExistsException") {
      await findMatchingHrmsUser(email);
      await setTemporaryPassword(email, input.temporaryPassword);
      return { username: email, created: false };
    }
    throw error;
  }
}

export async function getHrmsCognitoEmployeeSub(
  emailInput: string
): Promise<string> {
  const email = emailInput.trim().toLowerCase();

  if (!email) {
    throw new Error("Employee email is required to resolve Cognito identity.");
  }

  const user = await client.send(
    new AdminGetUserCommand({
      UserPoolId: getPoolId(),
      Username: email,
    })
  );

  const attributes = Object.fromEntries(
    (user.UserAttributes || []).map((item) => [item.Name, item.Value])
  );

  if (
    attributes.email?.trim().toLowerCase() !== email ||
    attributes.email_verified !== "true" ||
    attributes["custom:hrms_migrated"] !== "true" ||
    !attributes.sub ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attributes.sub)
  ) {
    throw new Error(
      "Cognito employee identity could not be safely verified. Manual reconciliation is required."
    );
  }

  return attributes.sub;
}
