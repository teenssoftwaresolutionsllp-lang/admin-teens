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

        if (!["hr", "ceo"].includes(role)) {
          return {
            status: 403,
            body: {
              error: "Only HR or CEO can provision reporting managers.",
            },
          };
        }

        const employeeResult = await client.query(
          `
            SELECT id, is_reporting_manager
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
