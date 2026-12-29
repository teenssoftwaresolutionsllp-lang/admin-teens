import { NextRequest, NextResponse } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const accessToken = request.cookies.get("hrms_access_token")?.value;

    if (!accessToken || !(await verifyCognitoAccessToken(accessToken))) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const employeeId = body.employeeId;
    const isReportingManager = body.isReportingManager;

    if (
      typeof employeeId !== "string" ||
      !employeeId.trim() ||
      typeof isReportingManager !== "boolean"
    ) {
      return NextResponse.json(
        {
          error:
            "A valid employee ID and manager permission are required.",
        },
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

        if (!profile) {
          return {
            status: 403,
            body: {
              error: "Unable to verify user permissions.",
            },
          };
        }

        const role = String(profile.role || "").toLowerCase();

        const adminRole = ["hr", "ceo"].includes(role);
        const delegated = await client.query(
          `SELECT
             COALESCE(bool_or(a.scope_type = 'company_wide'), FALSE) AS company_wide,
             COALESCE(array_agg(DISTINCT ad.department_id)
               FILTER (WHERE ad.department_id IS NOT NULL), ARRAY[]::uuid[]) AS department_ids,
             COUNT(*) > 0 AS can_edit
           FROM public.employees me
           JOIN public.hr_role_assignments a ON a.employee_id = me.id
           JOIN public.hr_assignment_permissions ap ON ap.assignment_id = a.id
           LEFT JOIN public.hr_assignment_departments ad ON ad.assignment_id = a.id
           WHERE me.user_id = $1
             AND a.status = 'active'
             AND a.effective_from <= CURRENT_DATE
             AND (a.expires_at IS NULL OR a.expires_at >= CURRENT_DATE)
             AND ap.module IN ('employees.profiles', 'employees.lifecycle')
             AND ap.action = 'edit'`,
          [actorId]
        );
        const scope = delegated.rows[0];
        if (!adminRole && scope?.can_edit !== true) {
          return {
            status: 403,
            body: { error: "You do not have permission to provision reporting managers." },
          };
        }

        const employeeResult = await client.query(
          `
            SELECT id, is_reporting_manager, department_id
            FROM public.employees
            WHERE id = $1
            FOR UPDATE
          `,
          [employeeId.trim()]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: { error: "Employee not found." },
          };
        }

        if (
          !adminRole &&
          scope?.company_wide !== true &&
          !(scope?.department_ids ?? []).includes(employee.department_id)
        ) {
          return {
            status: 403,
            body: { error: "You do not have permission to manage an employee outside your assigned department scope." },
          };
        }

        if (
          !isReportingManager &&
          employee.is_reporting_manager === true
        ) {
          const reportsResult = await client.query(
            `
              SELECT EXISTS (
                SELECT 1
                FROM public.employees
                WHERE reporting_manager_id = $1
              ) AS has_direct_reports
            `,
            [employee.id]
          );

          if (reportsResult.rows[0]?.has_direct_reports === true) {
            return {
              status: 409,
              body: {
                error:
                  "This employee still has direct reports. Reassign or remove those reporting relationships before revoking manager access.",
              },
            };
          }
        }

        await client.query(
          `
            UPDATE public.employees
            SET is_reporting_manager = $1
            WHERE id = $2
          `,
          [isReportingManager, employee.id]
        );

        return {
          status: 200,
          body: {
            success: true,
            employeeId: employee.id,
            isReportingManager,
            message: isReportingManager
              ? "Employee provisioned as a Reporting Manager."
              : "Reporting Manager access revoked.",
          },
        };
      }
    );

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("Reporting manager permission API error:", error);

    return NextResponse.json(
      { error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
