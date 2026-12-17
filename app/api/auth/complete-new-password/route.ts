import { NextResponse } from "next/server";
import { completeNewPasswordChallenge } from "@/lib/cognito-client";
import { createCognitoLoginSession } from "@/lib/cognito-login-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const email =
      typeof body.email === "string" ? body.email.trim() : "";
    const newPassword =
      typeof body.newPassword === "string" ? body.newPassword : "";
    const challengeSession =
      typeof body.challengeSession === "string"
        ? body.challengeSession
        : "";

    if (
      !email ||
      !challengeSession ||
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return NextResponse.json(
        { error: "Please provide a valid email, challenge session and password between 8 and 128 characters." },
        { status: 400 },
      );
    }

    const authData = await completeNewPasswordChallenge(
      email,
      newPassword,
      challengeSession,
    );

    const authentication = authData.AuthenticationResult;
    const accessToken = authentication?.AccessToken;
    const idToken = authentication?.IdToken;

    if (!accessToken || !idToken) {
      return NextResponse.json(
        { error: "Cognito did not return the required authentication tokens." },
        { status: 401 },
      );
    }

    return await createCognitoLoginSession(
      accessToken,
      idToken,
      authentication?.RefreshToken,
      authentication?.ExpiresIn ?? 3600,
      true,
    );
  } catch (error) {
    const errorName =
      error instanceof Error ? error.name : "";

    if (
      errorName === "NotAuthorizedException" ||
      errorName === "InvalidParameterException"
    ) {
      return NextResponse.json(
        { error: "The temporary password or challenge session is invalid or expired. Please sign in again." },
        { status: 400 },
      );
    }

    if (errorName === "InvalidPasswordException") {
      return NextResponse.json(
        { error: "The new password does not meet your organization's password policy." },
        { status: 400 },
      );
    }

    if (
      errorName === "LimitExceededException" ||
      errorName === "TooManyRequestsException"
    ) {
      return NextResponse.json(
        { error: "Too many attempts. Please wait and try again." },
        { status: 429 },
      );
    }

    console.error(
      "Complete new password challenge error:",
      errorName || "UnknownError",
    );

    return NextResponse.json(
      { error: "Unable to complete password setup. Please try again." },
      { status: 500 },
    );
  }
}
