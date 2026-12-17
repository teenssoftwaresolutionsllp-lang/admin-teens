import { NextResponse } from "next/server";
import { authenticateWithCognito } from "@/lib/cognito-client";
import { createCognitoLoginSession } from "@/lib/cognito-login-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let stage = "request";

  try {
    const body = await request.json();
    const email =
      typeof body.email === "string" ? body.email.trim() : "";
    const password =
      typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 },
      );
    }

    stage = "cognito_authentication";
    const authData = await authenticateWithCognito(email, password);

    if (authData.ChallengeName) {
      if (
        authData.ChallengeName !== "NEW_PASSWORD_REQUIRED" ||
        !authData.Session
      ) {
        return NextResponse.json(
          { error: "This account requires an unsupported sign-in challenge. Please contact HR." },
          { status: 409 },
        );
      }

      return NextResponse.json(
        {
          challengeName: authData.ChallengeName,
          challengeSession: authData.Session,
          email,
        },
        { status: 409 },
      );
    }

    const authentication = authData.AuthenticationResult;
    const accessToken = authentication?.AccessToken;
    const idToken = authentication?.IdToken;

    if (!accessToken || !idToken) {
      return NextResponse.json(
        { error: "Cognito did not return the required authentication tokens." },
        { status: 401 },
      );
    }

    stage = "profile_mapping_and_session";
    return await createCognitoLoginSession(
      accessToken,
      idToken,
      authentication?.RefreshToken,
      authentication?.ExpiresIn ?? 3600,
    );
  } catch (error) {
    const err = error instanceof Error ? error : new Error("Unknown error");
    const errorName = err.name;
    const safeMessage = err.message.slice(0, 300);

    if (
      errorName === "NotAuthorizedException" ||
      errorName === "UserNotFoundException"
    ) {
      return NextResponse.json(
        { error: "Invalid login credentials." },
        { status: 401 },
      );
    }

    if (errorName === "UserNotConfirmedException") {
      return NextResponse.json(
        { error: "Your Cognito account is not confirmed. Please contact HR." },
        { status: 403 },
      );
    }

    console.error("Cognito login diagnostic:", {
      stage,
      errorName,
      safeMessage,
    });

    return NextResponse.json(
      { error: "Unable to complete login. Please try again." },
      { status: 500 },
    );
  }
}
