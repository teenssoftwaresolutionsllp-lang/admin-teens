import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Your session has expired. Please log in again." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const result = await withCognitoTransaction(
      accessToken,
      async (client, actorId) => {
        const profileResult = await client.query(
          `
            SELECT role
            FROM public.profiles
            WHERE id = $1
            LIMIT 1
          `,
          [actorId]
        );

        const profile = profileResult.rows[0];

        if (!profile || !["hr", "ceo"].includes(profile.role)) {
          return {
            status: 403,
            body: {
              error: "Only HR and CEO can update attendance settings.",
            },
          };
        }

        // GLOBAL SETTING
        if (body.scope === "global") {
          const enabled =
            body.countApprovedLeavesTowardWeeklyMinimum;

          if (typeof enabled !== "boolean") {
            return {
              status: 400,
              body: { error: "Invalid global attendance setting value." },
            };
          }

          await client.query(
            `
              INSERT INTO public.attendance_settings (
                setting_key,
                employee_id,
                count_approved_leaves_toward_weekly_minimum,
                updated_by,
                updated_at
              )
              VALUES ('global', NULL, $1, $2, now())
              ON CONFLICT (setting_key)
              DO UPDATE SET
                employee_id = NULL,
                count_approved_leaves_toward_weekly_minimum = EXCLUDED.count_approved_leaves_toward_weekly_minimum,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            `,
            [enabled, actorId]
          );

          return {
            status: 200,
            body: {
              success: true,
              scope: "global",
              settingKey: "global",
              countApprovedLeavesTowardWeeklyMinimum: enabled,
            },
          };
        }

        // EMPLOYEE SETTING
        if (body.scope === "employee") {
          const employeeId = body.employeeId;

          if (
            typeof employeeId !== "string" ||
            !UUID_REGEX.test(employeeId)
          ) {
            return {
              status: 400,
              body: { error: "Invalid employee ID." },
            };
          }

          const employeeResult = await client.query(
            `
              SELECT id
              FROM public.employees
              WHERE id = $1
              LIMIT 1
            `,
            [employeeId]
          );

          if (!employeeResult.rows[0]) {
            return {
              status: 404,
              body: { error: "Employee not found." },
            };
          }

          const settingKey = `employee:${employeeId}`;

          // RESET EMPLOYEE OVERRIDE
          if (body.reset === true) {
            await client.query(
              `
                DELETE FROM public.attendance_settings
                WHERE setting_key = $1
              `,
              [settingKey]
            );

            return {
              status: 200,
              body: {
                success: true,
                scope: "employee",
                reset: true,
                settingKey,
                employeeId,
                message: "Employee now uses the global setting.",
              },
            };
          }

          const enabled =
            body.countApprovedLeavesTowardWeeklyMinimum;

          if (typeof enabled !== "boolean") {
            return {
              status: 400,
              body: { error: "Invalid employee attendance setting value." },
            };
          }

          await client.query(
            `
              INSERT INTO public.attendance_settings (
                setting_key,
                employee_id,
                count_approved_leaves_toward_weekly_minimum,
                updated_by,
                updated_at
              )
              VALUES ($1, $2, $3, $4, now())
              ON CONFLICT (setting_key)
              DO UPDATE SET
                employee_id = EXCLUDED.employee_id,
                count_approved_leaves_toward_weekly_minimum = EXCLUDED.count_approved_leaves_toward_weekly_minimum,
                updated_by = EXCLUDED.updated_by,
                updated_at = now()
            `,
            [settingKey, employeeId, enabled, actorId]
          );

          return {
            status: 200,
            body: {
              success: true,
              scope: "employee",
              settingKey,
              employeeId,
              countApprovedLeavesTowardWeeklyMinimum: enabled,
            },
          };
        }

        return {
          status: 400,
          body: { error: "Invalid setting scope." },
        };
      }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error("Attendance settings update failed:", error);

    return NextResponse.json(
      { error: "Unable to update attendance settings." },
      { status: 500 }
    );
  }
}
