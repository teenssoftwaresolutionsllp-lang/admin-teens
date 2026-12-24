import { NextRequest, NextResponse } from "next/server";
import { requestCognitoPasswordReset } from "../../../../lib/cognito-password-recovery";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    try {
      await requestCognitoPasswordReset(email);
    } catch (error) {
      // Do not reveal whether an account exists or is eligible for recovery.
      console.error("Cognito password reset request failed:", error instanceof Error ? error.name : "UnknownError");
    }

    return NextResponse.json({
      message: "If the account is eligible, a password reset code will be sent to its registered email.",
    });
  } catch {
    return NextResponse.json({ error: "Unable to process the password reset request." }, { status: 400 });
  }
}
