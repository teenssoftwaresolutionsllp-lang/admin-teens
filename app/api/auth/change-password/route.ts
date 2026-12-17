import { NextRequest, NextResponse } from "next/server";
import { changeCognitoPassword } from "@/lib/cognito-client";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Your session has expired. Please log in again." },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    const currentPassword = body?.currentPassword;
    const newPassword = body?.newPassword;

    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      !currentPassword ||
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return NextResponse.json(
        { error: "Please provide a valid current password and a new password between 8 and 128 characters." },
        { status: 400 },
      );
    }

    const profile = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const result = await client.query(
          `SELECT id, role, must_change_password
           FROM public.profiles
           WHERE id = $1
           LIMIT 1`,
          [actorId],
        );

        return result.rows[0] ?? null;
      },
    );

    if (
      !profile ||
      profile.role !== "employee" ||
      profile.must_change_password !== true
    ) {
      return NextResponse.json(
        { error: "You are not authorized to change your password through this process." },
        { status: 403 },
      );
    }

    await changeCognitoPassword(
      accessToken,
      currentPassword,
      newPassword,
    );

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const update = await client.query(
          `UPDATE public.profiles
           SET must_change_password = false,
               updated_at = now()
           WHERE id = $1
             AND role = 'employee'
             AND must_change_password = true
           RETURNING id`,
          [actorId],
        );

        if (update.rowCount !== 1) {
          return null;
        }

        const employee = await client.query(
          `SELECT is_reporting_manager
           FROM public.employees
           WHERE user_id = $1
           LIMIT 1`,
          [actorId],
        );

        return {
          redirectTo: employee.rows[0]?.is_reporting_manager
            ? "/workspace"
            : "/portal",
        };
      },
    );

    if (!result) {
      return NextResponse.json(
        { error: "Your password was changed, but your account update needs administrator assistance." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Password changed successfully.",
      redirectTo: result.redirectTo,
    });
  } catch (error) {
    const errorName =
      error instanceof Error ? error.name : "";

    if (errorName === "NotAuthorizedException") {
      return NextResponse.json(
        { error: "Your current password is incorrect or your session is no longer valid." },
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

    console.error("Change password error:", errorName || "UnknownError");

    return NextResponse.json(
      { error: "Unable to change your password right now. Please try again." },
      { status: 500 },
    );
  }
}
