import { NextRequest, NextResponse } from "next/server";
import { confirmCognitoPasswordReset } from "../../../../lib/cognito-password-recovery";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const password = typeof body.newPassword === "string" ? body.newPassword : "";

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (!code || code.length > 32) {
      return NextResponse.json({ error: "Enter the verification code." }, { status: 400 });
    }
    if (password.length < 8 || password.length > 128) {
      return NextResponse.json({ error: "Password must be between 8 and 128 characters." }, { status: 400 });
    }

    await confirmCognitoPasswordReset(email, code, password);
    return NextResponse.json({ message: "Password reset successful. You can now sign in." });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    console.error("Cognito password confirmation failed:", name || "UnknownError");
    return NextResponse.json(
      { error: "Password reset failed. Check the email, verification code, and password requirements, then try again." },
      { status: 400 },
    );
  }
}
