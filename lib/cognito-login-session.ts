import { NextResponse } from "next/server";
import { withCognitoTransaction } from "@/lib/cognito-identity";
import { ensureCognitoProfileMapping } from "@/lib/cognito-profile-mapping";

const temporaryLoginStatuses = [
  "pending",
  "probation",
  "resigned",
  "laid_off",
];

export async function createCognitoLoginSession(
  accessToken: string,
  idToken: string,
  refreshToken: string | undefined,
  expiresIn: number,
  completeInitialPasswordChange = false,
) {
  const mapping = await ensureCognitoProfileMapping(idToken);

  const account = await withCognitoTransaction(
    accessToken,
    async (client, actorId) => {
      const profileResult = await client.query(
        `SELECT *
         FROM public.profiles
         WHERE id = $1
         LIMIT 1`,
        [actorId],
      );

      const profile = profileResult.rows[0] ?? null;

      if (!profile) {
        return { profile: null, employee: null };
      }

      const employeeResult = await client.query(
        `SELECT
           id, status, notice_status, user_id,
           temporary_login_expires_at,
           planned_last_working_date,
           is_reporting_manager
         FROM public.employees
         WHERE user_id = $1
         LIMIT 1`,
        [actorId],
      );

      return {
        profile,
        employee: employeeResult.rows[0] ?? null,
      };
    },
  );

  const { profile, employee } = account;

  if (profile && profile.id !== mapping.profileId) {
    throw new Error("Cognito identity and HRMS profile mapping do not match.");
  }

  if (!profile) {
    return NextResponse.json(
      { error: "Unable to find your employee profile. Please contact HR." },
      { status: 403 },
    );
  }

  if (employee) {
    const employeeStatus = employee.status?.trim().toLowerCase();
    const noticeStatus = employee.notice_status?.trim().toLowerCase();

    if (employeeStatus === "active") {
      // Active employees retain permanent login access.
    } else if (
      employeeStatus === "on_notice" ||
      (employeeStatus === "resigned" &&
        noticeStatus === "notice_period")
    ) {
      const lastWorkingDate = employee.planned_last_working_date;
      const expiry = lastWorkingDate
        ? new Date(`${lastWorkingDate}T23:59:59.999+05:30`)
        : null;

      if (!expiry || Number.isNaN(expiry.getTime()) || new Date() > expiry) {
        return NextResponse.json(
          { error: "Your notice-period login access has expired. Please contact HR." },
          { status: 403 },
        );
      }
    } else if (
      employeeStatus === "resigned" &&
      ["notice_completed", "early_release"].includes(noticeStatus ?? "")
    ) {
      const expiry = employee.temporary_login_expires_at
        ? new Date(employee.temporary_login_expires_at)
        : null;

      if (!expiry || Number.isNaN(expiry.getTime()) || new Date() > expiry) {
        return NextResponse.json(
          { error: "Your temporary login credentials have expired. Please contact HR." },
          { status: 403 },
        );
      }
    } else if (temporaryLoginStatuses.includes(employeeStatus ?? "")) {
      const expiry = employee.temporary_login_expires_at
        ? new Date(employee.temporary_login_expires_at)
        : null;

      if (!expiry || Number.isNaN(expiry.getTime()) || new Date() > expiry) {
        return NextResponse.json(
          { error: "Your temporary login credentials have expired. Please contact HR." },
          { status: 403 },
        );
      }
    } else {
      return NextResponse.json(
        { error: "Your account is not currently eligible for login. Please contact HR." },
        { status: 403 },
      );
    }
  }

  if (
    completeInitialPasswordChange &&
    (profile.role || "employee") === "employee" &&
    profile.must_change_password === true
  ) {
    const updated = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const result = await client.query(
          `UPDATE public.profiles
           SET must_change_password = false,
               updated_at = now()
           WHERE id = $1
             AND role = 'employee'
             AND must_change_password = true
           RETURNING id`,
          [actorId],
        );
        return result.rowCount === 1;
      },
    );

    if (!updated) {
      return NextResponse.json(
        { error: "Your password was changed, but your account needs HR assistance." },
        { status: 409 },
      );
    }

    profile.must_change_password = false;
  }

  const role = profile.role || "employee";
  const isReportingManager =
    role === "employee" && employee?.is_reporting_manager === true;
  const mustChangePassword =
    role === "employee" && profile.must_change_password === true;

  const redirectTo = mustChangePassword
    ? "/change-password"
    : role === "employee"
      ? isReportingManager
        ? "/workspace"
        : "/portal"
      : "/dashboard";

  const response = NextResponse.json({
    user: { id: profile.id, email: mapping.email },
    profile,
    role,
    isReportingManager,
    mustChangePassword,
    redirectTo,
  });

  response.cookies.set("hrms_access_token", accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: expiresIn,
  });

  response.cookies.set("hrms_cognito_username", mapping.email, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });

  if (refreshToken) {
    response.cookies.set("hrms_refresh_token", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
  }

  return response;
}
