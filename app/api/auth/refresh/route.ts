import { NextRequest, NextResponse } from "next/server";
import { refreshCognitoSession } from "@/lib/cognito-client";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const refreshToken = request.cookies.get("hrms_refresh_token")?.value;
  const username = request.cookies.get("hrms_cognito_username")?.value;

  if (!refreshToken || !username) {
    return NextResponse.json(
      { error: "Your session has expired. Please sign in again." },
      { status: 401 },
    );
  }

  try {
    const result = await refreshCognitoSession(refreshToken, username);
    const accessToken = result.AuthenticationResult?.AccessToken;
    const expiresIn = result.AuthenticationResult?.ExpiresIn ?? 3600;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      throw new Error("Invalid refreshed access token");
    }

    const response = NextResponse.json({ success: true });

    response.cookies.set("hrms_access_token", accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: expiresIn,
    });

    const rotatedRefreshToken = result.AuthenticationResult?.RefreshToken;
    if (rotatedRefreshToken) {
      response.cookies.set("hrms_refresh_token", rotatedRefreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
      });
    }

    return response;
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "";

    if (
      errorName === "NotAuthorizedException" ||
      errorName === "RefreshTokenReuseException" ||
      errorName === "InvalidParameterException"
    ) {
      const response = NextResponse.json(
        { error: "Your session has expired. Please sign in again." },
        { status: 401 },
      );
      response.cookies.delete("hrms_access_token");
      response.cookies.delete("hrms_refresh_token");
      response.cookies.delete("hrms_cognito_username");
      return response;
    }

    console.error("Cognito session refresh failed:", errorName);

    return NextResponse.json(
      { error: "Unable to refresh your session. Please try again." },
      { status: 503 },
    );
  }
}
