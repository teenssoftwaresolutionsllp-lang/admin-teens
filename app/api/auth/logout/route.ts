import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const response = NextResponse.json({
      success: true,
      message: "Logged out successfully",
    });

    response.cookies.set("hrms_access_token", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    response.cookies.set("hrms_refresh_token", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    response.cookies.set("hrms_cognito_username", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });

    return response;
  } catch (error) {
    console.error("Logout error:", error);

    return NextResponse.json(
      { error: "Unexpected error during logout" },
      { status: 500 },
    );
  }
}
