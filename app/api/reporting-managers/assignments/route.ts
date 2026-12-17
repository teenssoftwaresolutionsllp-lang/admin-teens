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
        { success: false, error: "Unauthorized." },
        { status: 401 }
      );
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid request body." },
        { status: 400 }
      );
    }

    const employeeId =
      typeof body.employeeId === "string" ? body.employeeId.trim() : "";

    const requestedManagerId =
      typeof body.managerEmployeeId === "string"
        ? body.managerEmployeeId.trim()
        : "";

    if (!employeeId) {
      return NextResponse.json(
        { success: false, error: "Employee ID is required." },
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
              success: false,
              error: "Unable to verify permissions.",
            },
          };
        }

        const role = String(profile.role || "").toLowerCase();
        const isAdmin = ["hr", "ceo"].includes(role);

        if (!isAdmin && role !== "employee") {
          return {
            status: 403,
            body: {
              success: false,
              error: "You are not authorized.",
            },
          };
        }

        let managerId = requestedManagerId;

        if (!isAdmin) {
          if (requestedManagerId) {
            return {
              status: 403,
              body: {
                success: false,
                error:
                  "You cannot assign employees on behalf of another manager.",
              },
            };
          }

          const currentManagerResult = await client.query(
            `
              SELECT id, project_id, is_reporting_manager
              FROM public.employees
              WHERE user_id = $1
              LIMIT 1
            `,
            [actorId]
          );

          const currentManager = currentManagerResult.rows[0];

          if (!currentManager) {
            return {
              status: 404,
              body: {
                success: false,
                error: "Employee record not found.",
              },
            };
          }

          if (currentManager.is_reporting_manager !== true) {
            return {
              status: 403,
              body: {
                success: false,
                error: "You are not authorized as a Reporting Manager.",
              },
            };
          }

          managerId = currentManager.id;
        }

        if (!managerId) {
          return {
            status: 400,
            body: {
              success: false,
              error: "Reporting Manager is required.",
            },
          };
        }

        const managerResult = await client.query(
          `
            SELECT id, user_id, project_id, is_reporting_manager
            FROM public.employees
            WHERE id = $1
            LIMIT 1
          `,
          [managerId]
        );

        const manager = managerResult.rows[0];

        if (!manager) {
          return {
            status: 404,
            body: {
              success: false,
              error: "Reporting Manager not found.",
            },
          };
        }

        if (
          manager.is_reporting_manager !== true ||
          !manager.user_id
        ) {
          return {
            status: 400,
            body: {
              success: false,
              error:
                "The selected employee is not an active Reporting Manager account.",
            },
          };
        }

        if (manager.id === employeeId) {
          return {
            status: 400,
            body: {
              success: false,
              error:
                "An employee cannot be their own Reporting Manager.",
            },
          };
        }

        const employeeResult = await client.query(
          `
            SELECT
              id,
              employee_id,
              first_name,
              last_name,
              project_id,
              reporting_manager_id
            FROM public.employees
            WHERE id = $1
            LIMIT 1
          `,
          [employeeId]
        );

        const employee = employeeResult.rows[0];

        if (!employee) {
          return {
            status: 404,
            body: {
              success: false,
              error: "Employee not found.",
            },
          };
        }

        if (!isAdmin) {
          if (employee.reporting_manager_id) {
            return {
              status: 409,
              body: {
                success: false,
                error:
                  "This employee is already assigned to a Reporting Manager. A transfer request must be approved by HR/CEO.",
              },
            };
          }

          const isBenchEmployee = employee.project_id === null;

          const isSameProject =
            employee.project_id !== null &&
            employee.project_id === manager.project_id;

          if (!isBenchEmployee && !isSameProject) {
            return {
              status: 403,
              body: {
                success: false,
                error:
                  "You can only add employees from your own project or unassigned bench employees.",
              },
            };
          }
        }

        if (employee.reporting_manager_id === manager.id) {
          return {
            status: 200,
            body: {
              success: true,
              message:
                "Employee is already assigned to this Reporting Manager.",
              employeeId: employee.id,
              managerEmployeeId: manager.id,
            },
          };
        }

        const updateResult = await client.query(
          `
            UPDATE public.employees
            SET reporting_manager_id = $1
            WHERE id = $2
              AND ($3::boolean = TRUE OR reporting_manager_id IS NULL)
            RETURNING
              id,
              employee_id,
              first_name,
              last_name,
              reporting_manager_id
          `,
          [manager.id, employee.id, isAdmin]
        );

        const updatedEmployee = updateResult.rows[0];

        if (!updatedEmployee) {
          return {
            status: 409,
            body: {
              success: false,
              error:
                "The employee assignment changed. Refresh and try again.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            message: "Reporting Manager assigned successfully.",
            employee: updatedEmployee,
            managerEmployeeId: manager.id,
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
  } catch (error: unknown) {
    console.error("Reporting Manager assignment API error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Failed to process Reporting Manager assignment.",
      },
      { status: 500 }
    );
  }
}
