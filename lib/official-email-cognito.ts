import {
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { cognitoClient } from "@/lib/cognito-client";
import { withCognitoTransaction } from "@/lib/cognito-identity";

function normalizeAccountName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

async function cognitoEmailExists(email: string): Promise<boolean> {
  const userPoolId = process.env.COGNITO_USER_POOL_ID;
  if (!userPoolId) {
    throw new Error("Cognito user-pool configuration is missing.");
  }

  try {
    let paginationToken: string | undefined;

    do {
      const result = await cognitoClient.send(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          Filter: `email = "${email}"`,
          Limit: 60,
          PaginationToken: paginationToken,
        })
      );

      const found = (result.Users ?? []).some((user) =>
        user.Attributes?.some(
          (attribute) =>
            attribute.Name === "email" &&
            attribute.Value?.toLowerCase() === email.toLowerCase()
        )
      );

      if (found) return true;
      paginationToken = result.PaginationToken;
    } while (paginationToken);

    return false;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown Cognito error";
    throw new Error(
      `Unable to verify Cognito email availability. Check the EC2 role has cognito-idp:ListUsers permission. ${detail}`
    );
  }
}

export async function getAvailableOfficialEmailCognito(
  accessToken: string,
  firstName: string,
  lastName: string
): Promise<string> {
  const first = normalizeAccountName(firstName);
  const last = normalizeAccountName(lastName);

  if (!first || !last) {
    throw new Error("The accepted offer name cannot be used to generate an official email.");
  }

  async function isTaken(email: string): Promise<boolean> {
    const employeeResult = await withCognitoTransaction(
      accessToken,
      async (client) => {
        const result = await client.query<{ taken: boolean }>(
          "SELECT public.is_add_employee_email_taken($1) AS taken",
          [email]
        );
        return result.rows[0]?.taken === true;
      }
    );

    if (employeeResult) return true;
    return cognitoEmailExists(email);
  }

  for (let length = 1; length <= last.length; length++) {
    const email = `${first}.${last.slice(0, length)}@teenss.com`;
    if (!(await isTaken(email))) return email;
  }

  for (let suffix = 2; suffix < 10000; suffix++) {
    const email = `${first}.${last}${suffix}@teenss.com`;
    if (!(await isTaken(email))) return email;
  }

  throw new Error("Unable to generate a unique official email. Please contact the system administrator.");
}
